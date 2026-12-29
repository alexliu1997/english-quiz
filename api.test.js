'use strict';
// node api.test.js（需與 grading.js、compose.js、api.js 同目錄）
var crypto = require('crypto');
global.gradeExam = require('./grading.js').gradeExam;
global.composeExam = require('./compose.js').composeExam;
var handle = require('./api.js').handle;

var passed = 0;
function assert(c, m) {
  if (!c) throw new Error('FAIL: ' + m);
  passed++;
}
function clone(v) { return JSON.parse(JSON.stringify(v)); }

// ---- 假 db（記憶體版，介面同 Code.gs；rows 回副本，模擬試算表）----
// HEADERS 對齊 SHEETS.md 的欄名清單；append / update 遇到清單外的欄位
// 直接丟錯（寫明分頁和欄名），跟 Code.gs 一樣，不默默丟資料。
var QUESTION_HEADERS = ['id', 'exam', 'type', 'stem', 'image', 'options',
  'items', 'answer', 'explanation', 'difficulty', 'skill', 'passageId', 'points'];
var HEADERS = {
  '帳號': ['account', 'name', 'salt', 'hash', 'role', 'token', 'tokenExp', 'createdAt'],
  '指派': ['account', 'exam'],
  '文章': ['id', 'title', 'text', 'image'],
  '卷子': ['id', 'exam', 'title', 'questionIds', 'timeLimitMin', 'category'],
  '作答紀錄': ['id', 'account', 'mode', 'exam', 'paperId', 'questionIds',
    'answers', 'score', 'maxScore', 'result', 'submittedAt', 'attemptId'],
  '會考': QUESTION_HEADERS, '學測': QUESTION_HEADERS, 'SAT': QUESTION_HEADERS,
  '多益': QUESTION_HEADERS, '雅思': QUESTION_HEADERS
};
function checkFields(name, obj) {
  Object.keys(obj).forEach(function (field) {
    if ((HEADERS[name] || []).indexOf(field) === -1) {
      throw new Error('分頁 ' + name + ' 沒有欄位：' + field);
    }
  });
}
function makeDb(withRemove) {
  var sheets = {
    '帳號': [], '指派': [], '文章': [], '卷子': [], '作答紀錄': [],
    '會考': [], '學測': [], 'SAT': [], '多益': [], '雅思': []
  };
  var db = {
    sheets: sheets,
    rows: function (name) { return clone(sheets[name] || []); },
    append: function (name, obj) {
      checkFields(name, obj);
      sheets[name].push(clone(obj));
    },
    update: function (name, keyField, keyValue, patch) {
      checkFields(name, patch);
      var row = sheets[name].filter(function (r) {
        return String(r[keyField]) === String(keyValue);
      })[0];
      if (!row) return false;
      Object.keys(patch).forEach(function (k) { row[k] = patch[k]; });
      return true;
    }
  };
  if (withRemove) {
    db.removeWhere = function (name, match) {
      var before = sheets[name].length;
      sheets[name] = sheets[name].filter(function (r) {
        return !Object.keys(match).every(function (k) {
          return String(r[k]) === String(match[k]);
        });
      });
      return before - sheets[name].length;
    };
  }
  return db;
}

var nowMs = 1700000000000;
var uuidSeq = 0;
var deps = {
  sha256: function (s) { return crypto.createHash('sha256').update(s, 'utf8').digest('hex'); },
  uuid: function () { return 'uuid-' + (++uuidSeq); },
  now: function () { return nowMs; }
};
function hashPw(salt, pw) {
  var h = salt + pw;
  for (var i = 0; i < 1000; i++) h = deps.sha256(h);
  return h;
}
function q(id, exam, over) {
  return Object.assign({
    id: id, exam: exam, type: 'single', stem: '題幹 ' + id, image: '',
    options: JSON.stringify(['a', 'b', 'c']), items: JSON.stringify([]),
    answer: JSON.stringify(1), explanation: '解析 ' + id,
    difficulty: 2, skill: '推論', passageId: '', points: 1
  }, over || {});
}

var db = makeDb(true);
// 老師帳號直接種進假 db（正式環境在試算表手動把 role 改 teacher）
db.append('帳號', {
  account: 'teacher1', name: '王老師', salt: 'tsalt',
  hash: hashPw('tsalt', 'teach123'), role: 'teacher',
  token: '', tokenExp: 0, createdAt: nowMs
});
db.append('文章', { id: 'p1', title: 'A Library', text: 'Mia opened a library.',
  image: ' images/papers/p1.png ' });
db.append('會考', q('q1', '會考', { passageId: 'p1' }));
db.append('會考', q('q2', '會考', {
  type: 'fill', options: JSON.stringify([]), answer: JSON.stringify('despite')
}));
db.append('會考', q('q3', '會考', {
  type: 'match', items: JSON.stringify(['brave', 'quiet']),
  options: JSON.stringify(['安靜的', '勇敢的']), answer: JSON.stringify([1, 0])
}));
db.append('學測', q('s1', '學測'));
db.append('卷子', {
  id: 'paper1', exam: '會考', title: '會考卷一',
  questionIds: JSON.stringify(['q2', 'q1']), timeLimitMin: 30, category: ' 考古題 '
});
db.append('卷子', {
  id: 'paper2', exam: '學測', title: '學測卷一',
  questionIds: JSON.stringify(['s1']), timeLimitMin: 20
});
db.append('指派', { account: '*', exam: '會考' }); // 全部學生可考會考

function call(req) { return handle(req, db, deps); }
var r;

// 1. register 成功，且 role 一律 student（帶 role: teacher 也沒用）
r = call({ action: 'register', account: 'student1', password: 'secret1', name: '小明', role: 'teacher' });
assert(r.ok && r.role === 'student', 'register ok, role forced student');
// 2. 重複註冊回錯
r = call({ action: 'register', account: 'student1', password: 'secret1', name: '小明' });
assert(!r.ok && /已存在/.test(r.error), 'duplicate register rejected');
// 3. 帳號格式與密碼長度
assert(!call({ action: 'register', account: 'AB', password: 'secret1', name: 'x' }).ok, 'bad account rejected');
assert(!call({ action: 'register', account: 'student2', password: '12345', name: 'x' }).ok, 'short password rejected');
call({ action: 'register', account: 'student2', password: 'secret2', name: '小華' });
// 4. login：錯密碼與不存在帳號同一個錯誤訊息
var wrongPw = call({ action: 'login', account: 'student1', password: 'wrong!!' });
var noUser = call({ action: 'login', account: 'ghost99', password: 'wrong!!' });
assert(!wrongPw.ok && wrongPw.error === noUser.error, 'login error does not distinguish');
r = call({ action: 'login', account: 'student1', password: 'secret1' });
assert(r.ok && r.token && r.role === 'student' && r.name === '小明', 'login ok');
var stu = r.token;
var stu2 = call({ action: 'login', account: 'student2', password: 'secret2' }).token;
var tea = call({ action: 'login', account: 'teacher1', password: 'teach123' }).token;
assert(tea, 'teacher login ok');

// 5. 沒 token / 假 token 被擋
assert(!call({ action: 'listExams' }).ok, 'no token rejected');
assert(!call({ action: 'listExams', token: 'fake' }).ok, 'fake token rejected');

// 6. listExams：* 指派讓學生看到會考與其卷子，看不到學測
r = call({ action: 'listExams', token: stu });
assert(r.ok && r.exams.length === 1 && r.exams[0].exam === '會考', '* assignment visible');
assert(r.exams[0].papers[0].id === 'paper1' && r.exams[0].papers[0].questionCount === 2 &&
  r.exams[0].papers[0].timeLimitMin === 30, 'paper summary in listExams');
assert(r.exams[0].papers[0].category === '考古題', 'paper category passed through, trimmed');

var originalBank = db.sheets['會考'];
db.sheets['會考'] = [
  q('a', '會考', { skill: ' 推論, 字彙、主旨， 推論 ' }),
  q('b', '會考', { skill: '字彙, ,、' }),
  q('c', '會考', { skill: '' }), q('d', '會考', { skill: null })
];
var summary = call({ action: 'listExams', token: stu }).exams[0];
assert(JSON.stringify(summary.skills) === JSON.stringify(['主旨', '字彙', '推論']),
  'listExams splits, trims, sorts and deduplicates skill names');
assert(Object.keys(summary).sort().join() === 'exam,papers,skills,types', 'summary has no questions');
db.sheets['會考'] = [q('blank', '會考', { skill: ' 、， ' })];
assert(call({ action: 'listExams', token: stu }).exams[0].skills.length === 0,
  'no skills from blanks or other exams');
db.sheets['會考'] = originalBank;

// 7. getPaper：照卷子順序、題目沒有 answer/explanation、附文章
r = call({ action: 'getPaper', token: stu, paperId: 'paper1' });
assert(r.ok && r.questions.map(function (x) { return x.id; }).join() === 'q2,q1', 'paper order preserved');
assert(r.questions.every(function (x) {
  return !('answer' in x) && !('explanation' in x);
}), 'getPaper strips answer/explanation');
assert(r.passages.length === 1 && r.passages[0].id === 'p1', 'passages included');
assert(r.passages[0].image === 'images/papers/p1.png', 'passage image passed through, trimmed');
// 8. 沒指派不能拿卷子
r = call({ action: 'getPaper', token: stu, paperId: 'paper2' });
assert(!r.ok, 'unassigned paper rejected');

// 9. compose：組卷結果題目一樣拿掉 answer/explanation
r = call({ action: 'compose', token: stu, opts: { exam: '會考', count: 2, seed: 42 } });
assert(r.ok && r.total === 2 && r.questionIds.length === 2, 'compose ok');
assert(r.questions.every(function (x) { return !('answer' in x); }), 'compose strips answer');
assert(!call({ action: 'compose', token: stu, opts: { exam: '學測', count: 1 } }).ok,
  'compose unassigned exam rejected');

// 10. submit（paper）：伺服器批改、結果附 answer/explanation、寫入作答紀錄
r = call({
  action: 'submit', token: stu, mode: 'paper', paperId: 'paper1',
  answers: { q2: 'Despite', q1: 0, ghost: 1 }
});
assert(r.ok && r.score === 1 && r.maxScore === 2, 'submit score correct');
assert(r.results[0].answer === 'despite' && r.results[0].explanation === '解析 q2',
  'submit result includes answer/explanation');
assert(db.sheets['作答紀錄'].length === 1 &&
  JSON.parse(db.sheets['作答紀錄'][0].answers).ghost === undefined,
  'submission stored, extra answers dropped');
var subId = r.submissionId;
(function testRetries() {
  var rows = db.sheets['作答紀錄'];
  var start = rows.length;
  function send(token, id, answers) {
    return call({ action: 'submit', mode: 'paper', paperId: 'paper1',
      token: token, attemptId: id, answers: answers });
  }
  var a = send(stu, 'try1', { q2: 'Despite' });
  var replay = send(stu, 'try1', {});
  assert(a.ok && replay.ok && a.submissionId === replay.submissionId &&
    a.score === replay.score && rows.length === start + 1, 'replay returns first grade');
  var b = send(stu, 'try2', {});
  assert(b.ok && b.submissionId !== a.submissionId && rows.length === start + 2, 'retake');
  var c = send(stu2, 'try1', {});
  assert(c.ok && c.submissionId !== a.submissionId && rows.length === start + 3, 'account scope');
  rows.splice(start);
})();

// 11. submit 夾帶無權限題目被拒（auto 模式混入學測 s1）
r = call({ action: 'submit', token: stu, mode: 'auto', questionIds: ['q1', 's1'], answers: {} });
assert(!r.ok && r.code === 'VALIDATION', 'submit with unassigned question rejected');
assert(db.sheets['作答紀錄'].length === 1, 'rejected submit not stored');

// 12. mySubmissions / getSubmission：自己看得到，別人看不到
r = call({ action: 'mySubmissions', token: stu });
assert(r.ok && r.submissions.length === 1 && r.submissions[0].id === subId, 'mySubmissions');
r = call({ action: 'getSubmission', token: stu, id: subId });
assert(r.ok && r.submission.result.score === 1, 'getSubmission own');
r = call({ action: 'getSubmission', token: stu2, id: subId });
assert(!r.ok, 'getSubmission of another student rejected');

// 13. 學生呼叫老師 action 被拒
assert(!call({ action: 'listStudents', token: stu }).ok, 'student listStudents rejected');
assert(!call({ action: 'assign', token: stu, account: 'student1', exam: '學測' }).ok,
  'student assign rejected');
assert(!call({ action: 'resetPassword', token: stu, account: 'student2' }).ok,
  'student resetPassword rejected');

// 14. 老師 assign 後學生能拿學測卷子；unassign 後不行
r = call({ action: 'assign', token: tea, account: 'student1', exam: '學測' });
assert(r.ok && !r.already, 'teacher assign ok');
assert(call({ action: 'assign', token: tea, account: 'student1', exam: '學測' }).already,
  'assign idempotent');
assert(call({ action: 'getPaper', token: stu, paperId: 'paper2' }).ok, 'assigned paper readable');
r = call({ action: 'unassign', token: tea, account: 'student1', exam: '學測' });
assert(r.ok && r.removed, 'unassign ok');
assert(!call({ action: 'getPaper', token: stu, paperId: 'paper2' }).ok, 'unassigned again rejected');

// 15. unassign 掉 * 涵蓋的考試（墓碑列蓋過 *），其他學生不受影響；再 assign 恢復
r = call({ action: 'unassign', token: tea, account: 'student1', exam: '會考' });
assert(r.ok && r.removed, 'unassign against * ok');
assert(!call({ action: 'getPaper', token: stu, paperId: 'paper1' }).ok, '* overridden by tombstone');
assert(call({ action: 'getPaper', token: stu2, paperId: 'paper1' }).ok, 'other student still assigned via *');
call({ action: 'assign', token: tea, account: 'student1', exam: '會考' });
assert(call({ action: 'getPaper', token: stu, paperId: 'paper1' }).ok, 're-assign restores access');

// 16. listStudents / listSubmissions（老師）
r = call({ action: 'listStudents', token: tea });
assert(r.ok && r.students.length === 2 &&
  r.students[0].exams.indexOf('會考') !== -1, 'listStudents with exams');
r = call({ action: 'listSubmissions', token: tea, account: 'student1' });
assert(r.ok && r.submissions.length === 1 && r.submissions[0].account === 'student1',
  'teacher listSubmissions filtered');
r = call({ action: 'getSubmission', token: tea, id: subId });
assert(r.ok && r.submission.account === 'student1', 'teacher getSubmission any');

// 17. resetPassword：回 6 位數字、舊 token 失效、新密碼可登入
r = call({ action: 'resetPassword', token: tea, account: 'student2' });
assert(r.ok && /^\d{6}$/.test(r.password), 'resetPassword returns 6 digits');
assert(!call({ action: 'listExams', token: stu2 }).ok, 'old token invalid after reset');
assert(call({ action: 'login', account: 'student2', password: r.password }).ok,
  'login with reset password');

// 18. token 過期
nowMs += 7 * 24 * 60 * 60 * 1000 + 1;
assert(!call({ action: 'listExams', token: stu }).ok, 'expired token rejected');
nowMs -= 7 * 24 * 60 * 60 * 1000 + 1;

// 19. 未知 action 回錯不丟例外
r = call({ action: 'explode', token: tea });
assert(!r.ok && /未知 action/.test(r.error), 'unknown action rejected');
assert(!handle(null, db, deps).ok, 'null req rejected without throwing');

// 20. 任何回應都不含 salt / hash 的值
var secrets = db.sheets['帳號'].map(function (a) { return [a.salt, a.hash]; }).flat();
var responses = JSON.stringify([
  call({ action: 'listStudents', token: tea }),
  call({ action: 'listExams', token: tea }),
  call({ action: 'getPaper', token: tea, paperId: 'paper1' }),
  call({ action: 'listSubmissions', token: tea })
]);
assert(secrets.every(function (s) { return responses.indexOf(s) === -1; }),
  'no salt/hash values in responses');

// 21. db 沒有 removeWhere 時，unassign / 再 assign 靠墓碑列也能運作
var db2 = makeDb(false);
db2.append('帳號', {
  account: 'teacher1', name: '王老師', salt: 'tsalt',
  hash: hashPw('tsalt', 'teach123'), role: 'teacher', token: '', tokenExp: 0, createdAt: nowMs
});
db2.append('學測', q('s1', '學測'));
db2.append('卷子', {
  id: 'paper2', exam: '學測', title: '學測卷一',
  questionIds: JSON.stringify(['s1']), timeLimitMin: 20
});
function call2(req) { return handle(req, db2, deps); }
call2({ action: 'register', account: 'student9', password: 'secret9', name: '小九' });
var tea2 = call2({ action: 'login', account: 'teacher1', password: 'teach123' }).token;
var stu9 = call2({ action: 'login', account: 'student9', password: 'secret9' }).token;
call2({ action: 'assign', token: tea2, account: 'student9', exam: '學測' });
assert(call2({ action: 'getPaper', token: stu9, paperId: 'paper2' }).ok, 'no-remove db: assign works');
call2({ action: 'unassign', token: tea2, account: 'student9', exam: '學測' });
assert(!call2({ action: 'getPaper', token: stu9, paperId: 'paper2' }).ok, 'no-remove db: unassign works');
call2({ action: 'assign', token: tea2, account: 'student9', exam: '學測' });
assert(call2({ action: 'getPaper', token: stu9, paperId: 'paper2' }).ok, 'no-remove db: re-assign works');
call2({ action: 'unassign', token: tea2, account: 'student9', exam: '學測' });
assert(!call2({ action: 'getPaper', token: stu9, paperId: 'paper2' }).ok, 'no-remove db: unassign again works');

// 22. append / update 遇到試算表沒有的欄位直接丟錯（寫明分頁和欄名），
//     不默默丟資料、也不寫一半
var rowsBefore = db.rows('帳號').length;
var appendErr = '';
try {
  db.append('帳號', { account: 'ghost1', nickname: '小幽' });
} catch (e) { appendErr = e.message; }
assert(appendErr === '分頁 帳號 沒有欄位：nickname',
  'append unknown field throws with sheet and field');
assert(db.rows('帳號').length === rowsBefore, 'failed append writes nothing');
var nameBefore = db.rows('帳號').filter(function (r) {
  return r.account === 'student1';
})[0].name;
var updateErr = '';
try {
  db.update('帳號', 'account', 'student1', { name: '改名', nickname: '小明明' });
} catch (e) { updateErr = e.message; }
assert(updateErr === '分頁 帳號 沒有欄位：nickname',
  'update unknown field throws with sheet and field');
assert(db.rows('帳號').filter(function (r) {
  return r.account === 'student1';
})[0].name === nameBefore, 'failed update writes nothing (no partial patch)');

// 23. 電腦命題排除做過的題目：只看自己的紀錄、做錯可再出、可取消勾選某份、題目不夠就少給
(function testExcludeDone() {
  var db3 = makeDb(true);
  function call3(req) { return handle(req, db3, deps); }
  db3.append('指派', { account: '*', exam: '會考' });
  ['e1', 'e2', 'e3', 'e4'].forEach(function (id) { db3.append('會考', q(id, '會考')); });
  db3.append('卷子', { id: 'ep1', exam: '會考', title: '卷一',
    questionIds: JSON.stringify(['e1', 'e2']), timeLimitMin: 10 });
  db3.append('卷子', { id: 'ep2', exam: '會考', title: '卷二',
    questionIds: JSON.stringify(['e3']), timeLimitMin: 10 });
  call3({ action: 'register', account: 'stuaa1', password: 'secret1', name: 'A' });
  call3({ action: 'register', account: 'stubb2', password: 'secret2', name: 'B' });
  var ta = call3({ action: 'login', account: 'stuaa1', password: 'secret1' }).token;
  var tb = call3({ action: 'login', account: 'stubb2', password: 'secret2' }).token;
  // A：卷一 e1 答對、e2 答錯；卷二 e3 答對
  var s1 = call3({ action: 'submit', token: ta, mode: 'paper', paperId: 'ep1', answers: { e1: 1, e2: 0 } });
  var s2 = call3({ action: 'submit', token: ta, mode: 'paper', paperId: 'ep2', answers: { e3: 1 } });
  assert(s1.ok && s2.ok, 'exclude setup submits ok');
  function ids(res) { return res.questionIds.slice().sort().join(); }
  function comp(token, extra) {
    return call3({ action: 'compose', token: token,
      opts: Object.assign({ exam: '會考', count: 4, seed: 7 }, extra) });
  }
  var r0 = comp(ta, {});
  assert(r0.ok && ids(r0) === 'e1,e2,e3,e4' && r0.excludeDone === false, 'no exclusion by default');
  var r1 = comp(ta, { excludeDone: true });
  assert(ids(r1) === 'e4' && r1.total === 1 && r1.shortBy === 3, 'exclude all done, short pool');
  var r2 = comp(ta, { excludeDone: true, retryWrong: true });
  assert(ids(r2) === 'e2,e4' && r2.shortBy === 2, 'wrong answers may come back');
  var r3 = comp(ta, { excludeDone: true, keepSubmissionIds: [s2.submissionId] });
  assert(ids(r3) === 'e3,e4', 'unticked paper lets its questions back');
  var r4 = comp(ta, { excludeDone: true, retryWrong: true, keepSubmissionIds: [s1.submissionId] });
  assert(ids(r4) === 'e1,e2,e4', 'unticked paper + retryWrong');
  var r5 = comp(tb, { excludeDone: true });
  assert(ids(r5) === 'e1,e2,e3,e4', 'other students history not used');
  // 同一題錯過又答對 -> retryWrong 也排除
  call3({ action: 'submit', token: ta, mode: 'paper', paperId: 'ep1', answers: { e1: 1, e2: 1 } });
  var r6 = comp(ta, { excludeDone: true, retryWrong: true });
  assert(ids(r6) === 'e4', 'right later counts as done');
  assert(!comp(ta, { excludeDone: true, keepSubmissionIds: 'x' }).ok, 'keepSubmissionIds must be array');
})();

console.log('ALL PASS (' + passed + ' assertions)');
