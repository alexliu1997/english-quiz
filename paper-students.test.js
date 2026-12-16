'use strict';
// 卷子 students 欄：只開放給特定學生的卷子（例如學校考卷）
const assert = require('node:assert/strict');
const {handle} = require('./api');
let seq = 0;
const deps = {
  now: () => 1000 + seq, uuid: () => 'uid' + (++seq), sha256: String,
  gradeExam: require('./grading').gradeExam,
  composeExam: require('./compose').composeExam
};
const q = id => ({id, stem: '題目' + id, type: 'single', answer: 0, options: ['yes', 'no'],
  explanation: '解說', points: 1});
const sheets = {
  帳號: ['teacher', 'ann', 'ben', 'cat'].map(account => ({
    account, token: account, role: account === 'teacher' ? 'teacher' : 'student', tokenExp: 999999
  })),
  // ann 個別指派，ben 和 cat 靠 * 指派
  指派: [{account: 'ann', exam: '會考'}, {account: '*', exam: '會考'}],
  卷子: [
    {id: 'school', exam: '會考', title: '學校段考', category: '學校考卷',
      questionIds: JSON.stringify(['s1', 's2']), timeLimitMin: 30, students: 'ann、cat',
      uploadedAt: '2026-12-10T08:00:00Z'},
    {id: 'past', exam: '會考', title: '115 會考考古題', category: '考古題',
      questionIds: JSON.stringify(['p1', 'p2']), timeLimitMin: 60},
    // 舊資料：沒有 students 欄
    {id: 'mock', exam: '會考', title: '模擬卷', category: '模擬題',
      questionIds: JSON.stringify(['m1', 's2']), timeLimitMin: 20}
  ],
  會考: ['s1', 's2', 'p1', 'p2', 'm1'].map(q),
  文章: [], 學校答案: [], 作答紀錄: []
};
const db = {
  rows: name => structuredClone(sheets[name] || []),
  append(name, row) { sheets[name].push(structuredClone(row)); },
  update(name, key, value, patch) {
    const row = sheets[name].find(item => item[key] === value);
    if (!row) return false;
    Object.assign(row, patch);
    return true;
  }
};
const call = (token, action, params = {}) => handle({token, action, ...params}, db, deps);
const ids = token => call(token, 'listExams').exams[0].papers.map(p => p.id);
const before = JSON.stringify(sheets.卷子);

// 1. 清單：指派到的學生看得到，其他學生（含 * 指派）看不到；老師全部看得到
assert.deepEqual(ids('ann'), ['school', 'past', 'mock']);
assert.deepEqual(ids('cat'), ['school', 'past', 'mock']);
assert.deepEqual(ids('ben'), ['past', 'mock']);
assert.deepEqual(ids('teacher'), ['school', 'past', 'mock']);
// 清單不洩漏名單和上傳時間；老師拿得到
assert.equal(call('ann', 'listExams').exams[0].papers[0].students, undefined);
assert.equal(call('ann', 'listExams').exams[0].papers[0].uploadedAt, undefined);
const tPapers = call('teacher', 'listExams').exams.find(e => e.exam === '會考').papers;
assert.deepEqual(tPapers.map(p => p.students), [['ann', 'cat'], [], []]);
assert.equal(tPapers[0].uploadedAt, Date.parse('2026-12-10T08:00:00Z'));
assert.equal(tPapers[1].uploadedAt, 0);

// 2. getPaper / submit：其他學生擋下
assert.equal(call('ann', 'getPaper', {paperId: 'school'}).ok, true);
const benGet = call('ben', 'getPaper', {paperId: 'school'});
assert.equal(benGet.ok, false);
assert.equal(benGet.questions, undefined);
assert.equal(call('ben', 'submit', {mode: 'paper', paperId: 'school', answers: {s1: 0}}).ok, false);
assert.equal(sheets.作答紀錄.length, 0);
const annSubmit = call('ann', 'submit', {mode: 'paper', paperId: 'school', answers: {s1: 0, s2: 0}});
assert.equal(annSubmit.ok, true, annSubmit.error);
assert.equal(sheets.作答紀錄.length, 1);

// 3. 電腦命題：ben 不會抽到只在學校考卷裡的 s1；s2 也在模擬卷裡，照常可抽
for (let seed = 1; seed <= 20; seed++) {
  const r = call('ben', 'compose', {opts: {exam: '會考', count: 10, seed}});
  assert.equal(r.ok, true, r.error);
  assert(!r.questionIds.includes('s1'), 'hidden question composed for ben');
  assert.deepEqual([...r.questionIds].sort(), ['m1', 'p1', 'p2', 's2']);
}
const annCompose = call('ann', 'compose', {opts: {exam: '會考', count: 10, seed: 1}});
assert(annCompose.questionIds.includes('s1'));
// 電腦命題交卷不能直接送隱藏題
assert.equal(call('ben', 'submit', {mode: 'auto', exam: '會考', questionIds: ['s1'], answers: {}}).ok, false);
assert.equal(call('ben', 'submit', {mode: 'auto', exam: '會考', questionIds: ['p1'], answers: {p1: 0}}).ok, true);

// 4. 老師檢討模式照常
const review = call('teacher', 'reviewPaper', {paperId: 'school', account: 'ann'});
assert.equal(review.ok, true, review.error);
assert.equal(review.online.results.length, 2);

// 5. 沒填 students 的舊卷子不受影響；資料列沒被改動
assert.equal(call('ben', 'getPaper', {paperId: 'past'}).ok, true);
assert.equal(call('ben', 'getPaper', {paperId: 'mock'}).ok, true);
assert.equal(JSON.stringify(sheets.卷子), before);

// 6. 沒有考試指派的學生，就算在名單上也看不到（students 只會縮小範圍）
sheets.指派 = [{account: 'ann', exam: '會考'}];
assert.deepEqual(call('cat', 'listExams').exams, []);
assert.equal(call('cat', 'getPaper', {paperId: 'school'}).ok, false);

console.log('Paper students PASS');
