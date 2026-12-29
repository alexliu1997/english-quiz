'use strict';

// 後端邏輯（Google Apps Script / Node 共用）。
// handle(req, db, deps) -> { ok: true, ... } 或 { ok: false, error: '中文錯誤訊息' }，不丟例外到外面。
// db:   rows(sheet) -> 物件陣列、append(sheet, obj)、update(sheet, keyField, keyValue, patch)
//       可選 removeWhere(sheet, matchObj)：Code.gs 有提供；沒有時 unassign 改寫墓碑列（見下方）。
// deps: { sha256(str) -> hex, uuid(), now() -> 毫秒 }
// grading.js / compose.js 需先載入（Apps Script 全域 gradeExam / composeExam；
// Node 測試把兩者掛到 global，或用 deps.gradeExam / deps.composeExam 注入）。

var EXAMS = ['會考', '學測', 'SAT', '多益', '雅思'];
var SHEET_ACCOUNT = '帳號';
var SHEET_ASSIGN = '指派';
var SHEET_PASSAGE = '文章';
var SHEET_PAPER = '卷子';
var SHEET_SUBMISSION = '作答紀錄';
var TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
var HASH_ROUNDS = 1000;

function fail(message, code) {
  var e = new Error(message);
  e.isApiError = true;
  if (code) e.code = code;
  throw e;
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function toTime(v) {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '') {
    var n = Number(v);
    if (isFinite(n)) return n;
    var t = Date.parse(v);
    return isFinite(t) ? t : NaN;
  }
  return NaN;
}

function toNumber(v, fallback) {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v))) return Number(v);
  return fallback;
}

// JSON 字串欄位解析；已經是陣列/物件就直接用，解析失敗回 fallback。
function parseJson(v, fallback) {
  if (Array.isArray(v) || isPlainObject(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    try { return JSON.parse(v); } catch (e) { return fallback; }
  }
  return fallback;
}

function hashPassword(deps, salt, password) {
  var h = salt + password;
  for (var i = 0; i < HASH_ROUNDS; i++) h = deps.sha256(h);
  return h;
}

function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------- 資料正規化 ----------

function normalizeQuestion(row, examName) {
  var answer = parseJson(row.answer, row.answer);
  if (row.type === 'single') answer = toNumber(answer, answer);
  if (row.type === 'fill' && typeof answer !== 'string' && answer !== undefined && answer !== null) {
    answer = String(answer);
  }
  return {
    id: String(row.id),
    exam: row.exam ? String(row.exam) : examName,
    type: row.type ? String(row.type) : '',
    stem: row.stem === undefined || row.stem === null ? '' : String(row.stem),
    image: row.image === undefined || row.image === null ? '' : String(row.image),
    options: parseJson(row.options, []),
    items: parseJson(row.items, []),
    answer: answer,
    explanation: row.explanation === undefined || row.explanation === null ? '' : String(row.explanation),
    difficulty: toNumber(row.difficulty, row.difficulty),
    skill: row.skill === undefined || row.skill === null ? '' : String(row.skill),
    passageId: row.passageId === undefined || row.passageId === null ? '' : String(row.passageId),
    points: toNumber(row.points, 1)
  };
}

// 回給學生的題目：明確列欄位，answer / explanation 不外流。
function stripQuestion(q) {
  return {
    id: q.id, exam: q.exam, type: q.type, stem: q.stem, image: q.image,
    options: q.options, items: q.items, difficulty: q.difficulty,
    skill: q.skill, passageId: q.passageId, points: q.points
  };
}

function loadQuestions(db, examName) {
  var byId = {};
  var list = [];
  db.rows(examName).forEach(function (row) {
    if (!row || row.id === undefined || row.id === null || String(row.id) === '') return;
    var q = normalizeQuestion(row, examName);
    if (!byId[q.id]) { byId[q.id] = q; list.push(q); }
  });
  return { list: list, byId: byId };
}

function loadAllQuestions(db) {
  var byId = {};
  EXAMS.forEach(function (examName) {
    var loaded = loadQuestions(db, examName);
loaded.list.forEach(function (q) { if (!byId[q.id]) byId[q.id] = q; });
  });
  return byId;
}

function collectPassages(db, questions) {
  var wanted = [];
  questions.forEach(function (q) {
    if (q.passageId && wanted.indexOf(q.passageId) === -1) wanted.push(q.passageId);
  });
  if (wanted.length === 0) return [];
  var byId = {};
  db.rows(SHEET_PASSAGE).forEach(function (row) {
    if (row && row.id !== undefined && row.id !== null) {
      byId[String(row.id)] = {
        id: String(row.id),
        title: row.title === undefined || row.title === null ? '' : String(row.title),
        text: row.text === undefined || row.text === null ? '' : String(row.text),
        // 文章圖片網址（海報、菜單、圖表等）。舊試算表沒有這欄就是空字串。
        image: row.image === undefined || row.image === null ? '' : String(row.image).trim()
      };
    }
  });
  return wanted.filter(function (id) { return byId[id]; })
    .map(function (id) { return byId[id]; });
}

function normalizePaper(row) {
  var ids = parseJson(row.questionIds, []);
  return {
    id: String(row.id),
    exam: row.exam ? String(row.exam) : '',
    title: row.title === undefined || row.title === null ? '' : String(row.title),
    questionIds: (Array.isArray(ids) ? ids : []).map(String),
    timeLimitMin: toNumber(row.timeLimitMin, 0),
    // 類別欄（考古題 / 模擬題 / 學校考卷）。舊試算表沒有這欄就是空字串，前端再依名稱判斷。
    category: row.category === undefined || row.category === null ? '' : String(row.category).trim(),
    // students 欄：填了帳號（逗號、頓號或空白分隔）就只有這些學生看得到這份卷子，
    // 考試層級的指派（包含 *）對這份卷子不算數。空白 = 照舊，指派到考試的學生都看得到。
    students: row.students === undefined || row.students === null ? []
      : String(row.students).split(/[\s,，、;；]+/).filter(function (a) { return a !== ''; }),
    // uploadedAt：學校考卷的上傳時間，老師檢討模式用來排序。空白 = 0，排在最後。
    uploadedAt: (function (t) { return isFinite(t) ? t : 0; })(toTime(row.uploadedAt))
  };
}

function canSeePaper(user, paper) {
  if (user.role === 'teacher') return true;
  if (!paper.students.length) return true;
  return paper.students.indexOf(user.account) !== -1;
}

// 只開放給特定學生的卷子裡、這位學生看不到的題目 id。
// 同一題若也在他看得到的卷子裡，就不算隱藏。
function hiddenQuestionIds(db, user) {
  if (user.role === 'teacher') return [];
  var hidden = {};
  var shown = {};
  loadPapers(db).forEach(function (p) {
    var target = canSeePaper(user, p) ? shown : hidden;
    p.questionIds.forEach(function (id) { target[id] = true; });
  });
  return Object.keys(hidden).filter(function (id) { return !shown[id]; });
}

function loadPapers(db) {
  return db.rows(SHEET_PAPER)
    .filter(function (row) { return row && row.id !== undefined && row.id !== null && String(row.id) !== ''; })
    .map(normalizePaper);
}

function normalizeSubmission(row) {
  var ids = parseJson(row.questionIds, []);
  return {
    id: String(row.id),
    account: row.account ? String(row.account) : '',
    mode: row.mode ? String(row.mode) : '',
    exam: row.exam ? String(row.exam) : '',
    paperId: row.paperId === undefined || row.paperId === null ? '' : String(row.paperId),
    questionIds: (Array.isArray(ids) ? ids : []).map(String),
    answers: parseJson(row.answers, {}),
    score: toNumber(row.score, 0),
    maxScore: toNumber(row.maxScore, 0),
    result: parseJson(row.result, null),
    submittedAt: toTime(row.submittedAt)
  };
}

function submissionSummary(s, includeAccount) {
  var out = {
    id: s.id, mode: s.mode, exam: s.exam, paperId: s.paperId,
    questionIds: s.questionIds, score: s.score, maxScore: s.maxScore,
    submittedAt: s.submittedAt
  };
  if (includeAccount) out.account = s.account;
  return out;
}

// ---------- 帳號 / 權限 ----------

function findAccount(db, account) {
  var found = null;
  db.rows(SHEET_ACCOUNT).forEach(function (row) {
    if (!found && row && String(row.account) === String(account)) found = row;
  });
  return found;
}

function requireAuth(req, db, deps) {
  var token = req.token;
  if (typeof token !== 'string' || token === '') fail('請先登入', 'AUTH');
  var found = null;
  db.rows(SHEET_ACCOUNT).forEach(function (row) {
    if (!found && row && row.token && String(row.token) === token) found = row;
  });
  if (!found || !(toTime(found.tokenExp) > deps.now())) {
    fail('登入已過期或無效，請重新登入', 'AUTH');
  }
  return {
    account: String(found.account),
    name: found.name === undefined || found.name === null ? '' : String(found.name),
    role: found.role === 'teacher' ? 'teacher' : 'student'
  };
}

function requireTeacher(user) {
  if (user.role !== 'teacher') fail('只有老師可以使用這個功能');
}

// 指派列依順序套用：exam 以 '!' 開頭是墓碑列（unassign 在 db 沒有刪除功能時寫入），
// 後寫的列覆蓋先寫的；account 為 '*' 的列對所有學生有效。
function assignedExams(db, account) {
  var set = {};
  db.rows(SHEET_ASSIGN).forEach(function (row) {
    if (!row || row.exam === undefined || row.exam === null) return;
    var rowAccount = String(row.account);
    if (rowAccount !== account && rowAccount !== '*') return;
    var exam = String(row.exam);
    if (exam.charAt(0) === '!') delete set[exam.slice(1)];
    else if (EXAMS.indexOf(exam) !== -1) set[exam] = true;
  });
  return EXAMS.filter(function (exam) { return set[exam]; });
}

function canAccessExam(db, user, exam) {
  if (user.role === 'teacher') return true; // 老師可預覽任何考試
  return assignedExams(db, user.account).indexOf(exam) !== -1;
}

function requireExamAccess(db, user, exam) {
if (EXAMS.indexOf(exam) === -1) fail('考試不存在：' + exam);
  if (!canAccessExam(db, user, exam)) fail('你沒有被指派這場考試：' + exam);
}

// ---------- actions ----------

function actionRegister(req, db, deps) {
  var account = typeof req.account === 'string' ? req.account : '';
  var password = typeof req.password === 'string' ? req.password : '';
  var name = typeof req.name === 'string' ? req.name.trim() : '';
  if (!/^[a-z0-9_]{3,20}$/.test(account)) fail('帳號需為 3–20 字小寫英數或底線');
  if (password.length < 6) fail('密碼至少 6 字');
  if (password.length > 128) fail('密碼太長');
  if (name === '') fail('請填寫姓名');
  if (name.length > 50) fail('姓名太長');
  if (/^[=+\-@]/.test(name)) fail('姓名格式不正確');
  if (findAccount(db, account)) fail('帳號已存在');
  var salt = deps.uuid();
  db.append(SHEET_ACCOUNT, {
    account: account,
    name: name,
    salt: salt,
    hash: hashPassword(deps, salt, password),
    role: 'student', // 一律學生；老師帳號請直接在試算表改 role
    token: '',
    tokenExp: 0,
    createdAt: deps.now()
  });
  return { ok: true, account: account, name: name, role: 'student' };
}

function actionLogin(req, db, deps) {
  var account = typeof req.account === 'string' ? req.account : '';
  var password = typeof req.password === 'string' ? req.password : '';
  var row = account ? findAccount(db, account) : null;
  // 帳號不存在也跑一次 hash，錯誤訊息不分帳號錯或密碼錯。
  var salt = row && row.salt ? String(row.salt) : 'no-such-account';
  var computed = hashPassword(deps, salt, password);
  if (!row || !safeEqual(computed, row.hash || '')) fail('帳號或密碼錯誤');
  var token = deps.uuid();
  db.update(SHEET_ACCOUNT, 'account', account, {
    token: token,
    tokenExp: deps.now() + TOKEN_TTL_MS
  });
  return {
    ok: true,
    token: token,
    account: account,
    name: row.name === undefined || row.name === null ? '' : String(row.name),
    role: row.role === 'teacher' ? 'teacher' : 'student'
  };
}

function actionListExams(req, db, deps, user) {
  var exams = user.role === 'teacher' ? EXAMS.slice() : assignedExams(db, user.account);
  var papers = loadPapers(db);
  var skillsFor = typeof module !== 'undefined' && module.exports
    ? require('./compose.js').collectExamSkills : collectExamSkills;
  return {
    ok: true,
    exams: exams.map(function (exam) {
      var questions = loadQuestions(db, exam).list;
      return {
        exam: exam,
        skills: skillsFor(questions),
        types: Array.from(new Set(questions.map(function (q) { return q.type; }))).sort(),
        papers: papers
          .filter(function (p) { return p.exam === exam && canSeePaper(user, p); })
          .map(function (p) {
            var out = {
              id: p.id, title: p.title,
              questionCount: p.questionIds.length,
              timeLimitMin: p.timeLimitMin,
              category: p.category
            };
            // 名單和上傳時間只給老師（檢討模式分學生用），學生端不外洩名單。
            if (user.role === 'teacher') {
              out.students = p.students.slice();
              out.uploadedAt = p.uploadedAt;
            }
            return out;
          })
      };
    })
  };
}

function actionReviewPaper(req, db, deps, user) {
  requireTeacher(user);
  var save = req.action === 'saveSchoolAnswers';
  var account = req.account || '';
  var student = account && findAccount(db, account);
  if ((save || account) && (!student || student.role === 'teacher')) fail('請選擇學生');
  var data = readPaper(req, db, user);
  var paper = data.paper;
  var questions = data.questions;
  var row, latest;
  var key = JSON.stringify([paper.id, account]);
  if (student) {
    row = db.rows('學校答案').find(function (item) { return item.id === key; });
    latest = loadSubmissions(db).find(function (s) {
      return s.account === account && s.mode === 'paper' && s.paperId === paper.id && s.exam === paper.exam;
    });
  }
  var answers = row ? parseJson(row.answers, null) : {};
  if (save) {
    if (!isPlainObject(req.answers)) fail('答案格式錯誤');
    if ((req.revision || '') !== (row ? row.revision : '')) fail('答案已更新，請重新載入後再編輯');
    answers = {};
    var remaining = Object.keys(req.answers).length;
    questions.forEach(function (q) {
      if (!Object.prototype.hasOwnProperty.call(req.answers, q.id)) return;
      remaining--;
      var a = req.answers[q.id];
      if (a === null || a === '') return;
      function valid(index) {
        return Number.isInteger(index) && index >= 0 && index < q.options.length;
      }
      if (q.type === 'single' && !valid(a) ||
          q.type === 'fill' && typeof a !== 'string' ||
          (q.type === 'match' || q.type === 'order') &&
            (!Array.isArray(a) || a.length !== (q.type === 'match' ? q.items : q.options).length ||
            !a.every(function (v) { return v === null || valid(v); }))) fail('答案格式錯誤：' + q.id);
      answers[q.id] = a;
    });
    if (remaining) fail('答案包含卷外題目');
  }
  if (!isPlainObject(answers)) fail('學校答案無法讀取');
  var grade = resolveGradeExam(deps);
  function mark(values) {
    var results = grade(questions, values).results;
    return {
      answers: values, results: results,
      correctCount: results.filter(function (r) { return r.correct; }).length
    };
  }
  data.school = mark(answers);
  data.online = latest ? mark(latest.answers) : null;
  if (latest) data.online.submittedAt = latest.submittedAt;
  data.revision = row ? row.revision : '';
  if (save) {
    data.revision = deps.uuid();
    var patch = { answers: JSON.stringify(answers), revision: data.revision };
    if (row) {
      if (!db.update('學校答案', 'id', key, patch)) fail('儲存失敗，請重新載入');
    } else {
      db.append('學校答案', Object.assign({ id: key, paperId: paper.id, account: account }, patch));
    }
  }
  return data;
}

function actionGetPaper(req, db, deps, user) {
  var data = readPaper(req, db, user);
  data.questions = data.questions.map(stripQuestion);
  return data;
}

function readPaper(req, db, user) {
  var paperId = req.paperId === undefined || req.paperId === null ? '' : String(req.paperId);
  var paper = null;
  loadPapers(db).forEach(function (p) { if (!paper && p.id === paperId) paper = p; });
  if (!paper) fail('找不到卷子');
  requireExamAccess(db, user, paper.exam);
  if (!canSeePaper(user, paper)) fail('找不到卷子');
  var loaded = loadQuestions(db, paper.exam);
  var questions = paper.questionIds.map(function (id) {
    var q = loaded.byId[id];
    if (!q) fail('卷子包含不存在的題目：' + id);
    return q;
  });
  return {
    ok: true,
    paper: {
      id: paper.id, exam: paper.exam, title: paper.title,
      questionIds: paper.questionIds, timeLimitMin: paper.timeLimitMin, category: paper.category
    },
    questions: questions,
    passages: collectPassages(db, questions)
  };
}

function resolveComposeExam(deps) {
  if (deps && typeof deps.composeExam === 'function') return deps.composeExam;
  if (typeof composeExam !== 'undefined') return composeExam;
  fail('系統設定錯誤：找不到 composeExam');
}

function resolveGradeExam(deps) {
  if (deps && typeof deps.gradeExam === 'function') return deps.gradeExam;
  if (typeof gradeExam !== 'undefined') return gradeExam;
  fail('系統設定錯誤：找不到 gradeExam');
}

// 這個學生做過的題目（只看自己的作答紀錄）。
// keepIds：學生取消勾選的作答紀錄 id，這幾份的題目不排除。
// retryWrong：只排除答對的題目；沒有逐題結果的舊紀錄就整份排除。
function doneQuestionIds(db, account, keepIds, retryWrong) {
  var keep = {};
  keepIds.forEach(function (id) { keep[String(id)] = true; });
  var done = {};
  loadSubmissions(db).forEach(function (s) {
    if (s.account !== account || keep[s.id]) return;
    var results = s.result && Array.isArray(s.result.results) ? s.result.results : null;
    if (retryWrong && results) {
      results.forEach(function (r) {
        if (r && r.correct === true && r.id !== undefined && r.id !== null) done[String(r.id)] = true;
      });
    } else {
      s.questionIds.forEach(function (id) { done[id] = true; });
    }
  });
  return Object.keys(done);
}

function actionCompose(req, db, deps, user) {
  if (!isPlainObject(req.opts)) fail('缺少組卷條件 opts');
  var opts = req.opts;
  var exam = typeof opts.exam === 'string' ? opts.exam : '';
  if (exam === '') fail('請指定考試 opts.exam');
  requireExamAccess(db, user, exam);
  ['types', 'skills', 'difficulties'].forEach(function (key) {
if (opts[key] !== undefined && !Array.isArray(opts[key])) {
      fail('opts.' + key + ' 需為陣列');
    }
  });
  if (opts.keepSubmissionIds !== undefined && !Array.isArray(opts.keepSubmissionIds)) {
    fail('opts.keepSubmissionIds 需為陣列');
  }
  var excludeDone = opts.excludeDone === true;
  var excludeIds = (excludeDone
    ? doneQuestionIds(db, user.account, opts.keepSubmissionIds || [], opts.retryWrong === true)
    : []).concat(hiddenQuestionIds(db, user));
  var loaded = loadQuestions(db, exam);
  var composed = resolveComposeExam(deps)(loaded.list, {
    excludeIds: excludeIds,
    count: opts.count,
    exam: exam,
    types: opts.types,
    skills: opts.skills,
    difficulties: opts.difficulties,
    // 沒給 seed 時用當下時間，避免每個學生組到同一份卷子。
    seed: (opts.seed === undefined || opts.seed === null) ? deps.now() : opts.seed
  });
  var questions = composed.questionIds.map(function (id) { return loaded.byId[id]; });
  return {
    ok: true,
    exam: exam,
    questionIds: composed.questionIds,
    total: composed.total,
    shortBy: composed.shortBy,
    excludeDone: excludeDone,
    questions: questions.map(stripQuestion),
    passages: collectPassages(db, questions)
  };
}

function actionSubmit(req, db, deps, user) {
  // Legacy clients without an ID still create independent submissions.
  var attempt = req.attemptId;
  if (attempt !== undefined) {
    if (typeof attempt !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(attempt)) {
      fail('作答編號格式不正確');
    }
    // doPost holds the script lock through the append and flush.
    var existing = db.rows(SHEET_SUBMISSION).find(function (row) {
      return String(row.account) === user.account && row.attemptId === attempt;
    });
    if (existing) {
      var prior = actionGetSubmission({ id: existing.id }, db, deps, user).submission;
      return Object.assign({}, prior.result, {
        ok: true, submissionId: prior.id, mode: prior.mode, exam: prior.exam,
        paperId: prior.paperId, questionIds: prior.questionIds,
        questions: prior.questions, passages: prior.passages,
        name: prior.name, submittedAt: prior.submittedAt
      });
    }
  }
  var mode = req.mode;
  if (mode !== 'paper' && mode !== 'auto') fail('mode 需為 paper 或 auto');
  var answers = req.answers === undefined ? {} : req.answers;
  if (!isPlainObject(answers)) fail('answers 需為物件');

  var questions;
  var paperId = '';
  var exam = '';

  if (mode === 'paper') {
    paperId = req.paperId === undefined || req.paperId === null ? '' : String(req.paperId);
    var paper = null;
    loadPapers(db).forEach(function (p) { if (!paper && p.id === paperId) paper = p; });
    if (!paper) fail('找不到卷子');
    requireExamAccess(db, user, paper.exam);
    if (!canSeePaper(user, paper)) fail('找不到卷子');
    exam = paper.exam;
    var loaded = loadQuestions(db, paper.exam);
    questions = paper.questionIds.map(function (id) {
      var q = loaded.byId[id];
      if (!q) fail('卷子包含不存在的題目：' + id);
      return q;
    });
  } else {
    if (!Array.isArray(req.questionIds) || req.questionIds.length === 0) {
      fail('缺少 questionIds');
    }
    var seen = {};
    var ids = [];
    req.questionIds.forEach(function (id) {
      var key = String(id);
      if (!seen[key]) { seen[key] = true; ids.push(key); }
    });
    var byId = loadAllQuestions(db);
    var hiddenIds = hiddenQuestionIds(db, user);
    questions = ids.map(function (id) {
      var q = byId[id];
      if (!q || hiddenIds.indexOf(id) !== -1) fail('題目不存在：' + id);
      return q;
    });
    // 每一題都要屬於有權限的考試；有帶 exam 時還要與題目一致。
    questions.forEach(function (q) {
      requireExamAccess(db, user, q.exam);
      if (typeof req.exam === 'string' && req.exam !== '' && req.exam !== q.exam) {
        fail('題目不屬於這場考試：' + q.id);
      }
    });
    var uniqueExams = [];
    questions.forEach(function (q) {
      if (uniqueExams.indexOf(q.exam) === -1) uniqueExams.push(q.exam);
    });
    exam = uniqueExams.length === 1 ? uniqueExams[0] : '';
  }

  if (questions.length === 0) fail('沒有可作答的題目');

  // 只留這份卷子的答案，多帶的 id 不存也不批。
  var cleanAnswers = {};
  questions.forEach(function (q) {
    if (Object.prototype.hasOwnProperty.call(answers, q.id)) {
      cleanAnswers[q.id] = answers[q.id];
    }
  });

  var graded = resolveGradeExam(deps)(questions, cleanAnswers);
  var byQuestionId = {};
  questions.forEach(function (q) { byQuestionId[q.id] = q; });
  var results = graded.results.map(function (r) {
    return {
      id: r.id, earned: r.earned, max: r.max, correct: r.correct,
      given: r.given, expected: r.expected,
      answer: byQuestionId[r.id].answer,
      explanation: byQuestionId[r.id].explanation
    };
  });

  var submissionId = deps.uuid();
  var submittedAt = deps.now();
  var questionIds = questions.map(function (q) { return q.id; });
  db.append(SHEET_SUBMISSION, {
    id: submissionId,
    attemptId: attempt || "",
    account: user.account,
    mode: mode,
    exam: exam,
    paperId: paperId,
    questionIds: JSON.stringify(questionIds),
    answers: JSON.stringify(cleanAnswers),
    score: graded.score,
    maxScore: graded.maxScore,
    result: JSON.stringify({
      score: graded.score, maxScore: graded.maxScore,
      bySkill: graded.bySkill, results: results
    }),
    submittedAt: submittedAt
  });

  return {
    ok: true,
    submissionId: submissionId,
    mode: mode,
    exam: exam,
    paperId: paperId,
    questionIds: questionIds,
    score: graded.score,
maxScore: graded.maxScore,
    bySkill: graded.bySkill,
    results: results,
    questions: questions,
    passages: collectPassages(db, questions),
    name: user.name,
    submittedAt: submittedAt
  };
}

function loadSubmissions(db) {
  return db.rows(SHEET_SUBMISSION)
    .filter(function (row) { return row && row.id !== undefined && row.id !== null && String(row.id) !== ''; })
    .map(normalizeSubmission)
    .sort(function (a, b) { return (b.submittedAt || 0) - (a.submittedAt || 0); });
}

function actionMySubmissions(req, db, deps, user) {
  return {
    ok: true,
    submissions: loadSubmissions(db)
      .filter(function (s) { return s.account === user.account; })
      .map(function (s) { return submissionSummary(s, false); })
  };
}

function actionGetSubmission(req, db, deps, user) {
  var id = req.id === undefined || req.id === null ? '' : String(req.id);
  var found = null;
  loadSubmissions(db).forEach(function (s) { if (!found && s.id === id) found = s; });
  // 學生只能看自己的；別人的紀錄一律回找不到，不透露是否存在。
  if (!found || (user.role !== 'teacher' && found.account !== user.account)) {
    fail('找不到作答紀錄');
  }
  // 結果頁要顯示題目/選項/文章，紀錄本身只有 id，所以一併附上（含 answer/explanation，
  // 這支本來就只有本人或老師能看）。題目若已被刪除就跳過該題，不讓整頁掛掉。
  var byId = loadAllQuestions(db);
  var questions = found.questionIds
    .filter(function (id) { return byId[id]; })
    .map(function (id) { return byId[id]; });
  var owner = findAccount(db, found.account);
  found.name = owner && owner.name !== undefined && owner.name !== null
    ? String(owner.name) : '';
  found.questions = questions;
  found.passages = collectPassages(db, questions);
  return { ok: true, submission: found };
}

function actionListStudents(req, db, deps, user) {
  requireTeacher(user);
  var students = [];
  db.rows(SHEET_ACCOUNT).forEach(function (row) {
    if (!row || row.role === 'teacher') return;
    var account = String(row.account);
    students.push({
      account: account,
      name: row.name === undefined || row.name === null ? '' : String(row.name),
      role: 'student',
      createdAt: toTime(row.createdAt),
      exams: assignedExams(db, account)
    });
  });
  return { ok: true, students: students };
}

function validateAssignTarget(req, db) {
  var account = typeof req.account === 'string' ? req.account : '';
  var exam = typeof req.exam === 'string' ? req.exam : '';
  if (EXAMS.indexOf(exam) === -1) fail('考試不存在：' + exam);
  if (account !== '*') {
    var row = findAccount(db, account);
    if (!row) fail('找不到學生帳號：' + account);
    if (row.role === 'teacher') fail('老師帳號不需要指派考試');
  }
  return { account: account, exam: exam };
}

function hasExactAssignRow(db, account, exam) {
  return db.rows(SHEET_ASSIGN).some(function (row) {
    return row && String(row.account) === account && String(row.exam) === exam;
  });
}

function actionAssign(req, db, deps, user) {
  requireTeacher(user);
  var target = validateAssignTarget(req, db);
  // 已有效且有直接指派列才算 already；被墓碑列取消過的要重新 append 一列蓋過去。
  var effective = assignedExams(db, target.account).indexOf(target.exam) !== -1;
  var already = effective && hasExactAssignRow(db, target.account, target.exam);
  if (!already) db.append(SHEET_ASSIGN, { account: target.account, exam: target.exam });
  return { ok: true, account: target.account, exam: target.exam, already: already };
}

function actionUnassign(req, db, deps, user) {
  requireTeacher(user);
  var target = validateAssignTarget(req, db);
  var removed = false;
  if (typeof db.removeWhere === 'function') {
    removed = db.removeWhere(SHEET_ASSIGN, { account: target.account, exam: target.exam }) > 0;
  }
  // 刪掉直接指派後若仍因 '*' 列而有效（或 db 沒有刪除功能），寫墓碑列取消。
  var stillAssigned = target.account === '*'
    ? hasExactAssignRow(db, '*', target.exam)
    : assignedExams(db, target.account).indexOf(target.exam) !== -1;
  if (stillAssigned) {
    // 永遠 append 新墓碑列蓋過先前的指派列（舊墓碑可能已被後來的指派蓋掉）。
    db.append(SHEET_ASSIGN, { account: target.account, exam: '!' + target.exam });
    removed = true;
  }
return { ok: true, account: target.account, exam: target.exam, removed: removed };
}

function actionResetPassword(req, db, deps, user) {
  requireTeacher(user);
  var account = typeof req.account === 'string' ? req.account : '';
  var row = findAccount(db, account);
  if (!row) fail('找不到學生帳號：' + account);
  if (row.role === 'teacher') fail('不能重設老師的密碼');
  var digits = String(parseInt(deps.sha256(deps.uuid() + ':' + deps.now()).slice(0, 8), 16) % 1000000);
  while (digits.length < 6) digits = '0' + digits;
  var salt = deps.uuid();
  db.update(SHEET_ACCOUNT, 'account', account, {
    salt: salt,
    hash: hashPassword(deps, salt, digits),
    token: '', // 同時讓舊登入失效
    tokenExp: 0
  });
  return { ok: true, account: account, password: digits };
}

function actionListSubmissions(req, db, deps, user) {
  requireTeacher(user);
  var account = typeof req.account === 'string' && req.account !== '' ? req.account : null;
  return {
    ok: true,
    submissions: loadSubmissions(db)
      .filter(function (s) { return !account || s.account === account; })
      .map(function (s) { return submissionSummary(s, true); })
  };
}

// ---------- 入口 ----------

function handle(req, db, deps) {
  try {
    if (!isPlainObject(req)) fail('請求格式錯誤');
    if (!db || typeof db.rows !== 'function' ||
        typeof db.append !== 'function' || typeof db.update !== 'function') {
      fail('系統設定錯誤：db 介面不完整');
    }
    if (!deps || typeof deps.sha256 !== 'function' ||
        typeof deps.uuid !== 'function' || typeof deps.now !== 'function') {
      fail('系統設定錯誤：deps 介面不完整');
    }

    switch (req.action) {
      case 'register': return actionRegister(req, db, deps);
      case 'login': return actionLogin(req, db, deps);
    }

    var user = requireAuth(req, db, deps);
    switch (req.action) {
      case 'listExams': return actionListExams(req, db, deps, user);
      case 'reviewPaper':
      case 'saveSchoolAnswers': return actionReviewPaper(req, db, deps, user);
      case 'getPaper': return actionGetPaper(req, db, deps, user);
      case 'compose': return actionCompose(req, db, deps, user);
      case 'submit': return actionSubmit(req, db, deps, user);
      case 'mySubmissions': return actionMySubmissions(req, db, deps, user);
      case 'getSubmission': return actionGetSubmission(req, db, deps, user);
      case 'listStudents': return actionListStudents(req, db, deps, user);
      case 'assign': return actionAssign(req, db, deps, user);
      case 'unassign': return actionUnassign(req, db, deps, user);
      case 'resetPassword': return actionResetPassword(req, db, deps, user);
      case 'listSubmissions': return actionListSubmissions(req, db, deps, user);
      default: fail('未知 action：' + String(req.action));
    }
  } catch (e) {
    var out = { ok: false, error: e && e.message ? String(e.message) : '系統錯誤' };
    if (e && e.code) out.code = e.code; // 前端靠 code:'AUTH' 判斷要清 token 重新登入
    if (!out.code && req && req.action === 'submit' && e && e.isApiError) {
      out.code = 'VALIDATION';
    }
    return out;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { handle: handle };
} else if (typeof window !== 'undefined') {
  window.QuizCore = window.QuizCore || {};
  window.QuizCore.handle = handle;
}
// Google Apps Script 兩者都沒有：handle 直接是全域函式，不做任何事。
