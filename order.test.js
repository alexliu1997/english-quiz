'use strict';
// 句子重組題（type: 'order'）：批改、顯示、老師填學校答案、作答區的純函式
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { gradeExam } = require('./grading');
const V = require('./view-utils');
const Order = require('./order');

const q = Object.assign({ id: 'o1', exam: '會考', type: 'order', stem: '這張照片捕捉到她的笑容。', image: '',
  options: ['her', 'The photo', 'smile.', 'captured'], items: [], answer: [1, 3, 0, 2],
  explanation: '', difficulty: 1, skill: '文法', passageId: '', points: 2 });
const grade = (given, over) => gradeExam([Object.assign({}, q, over)], { o1: given }).results[0];

// 批改：全對給滿分，其他都是零分，壞掉的答案不會出錯
assert.deepEqual(grade([1, 3, 0, 2]), { id: 'o1', earned: 2, max: 2, correct: true, given: [1, 3, 0, 2], expected: [1, 3, 0, 2] });
for (const bad of [[1, 0, 3, 2], [1, 3, 0], [1, 3, 0, 0], [1, 3, 0, 9], [1, 3, null, 2], '1,3,0,2', 3, null]) {
  assert.equal(grade(bad).earned, 0, JSON.stringify(bad));
  assert.equal(grade(bad).max, 2);
}
assert.equal(gradeExam([q], {}).results[0].given, null);

// 兩塊一樣的字互換也算對
const twin = { options: ['the', 'cat', 'saw', 'the', 'dog.'], answer: [0, 1, 2, 3, 4] };
assert(grade([3, 1, 2, 0, 4], twin).correct);
assert(!grade([3, 4, 2, 0, 1], twin).correct);

// 題目寫錯時說得出是哪一題
for (const over of [{ answer: [1, 3, 0] }, { answer: [1, 1, 0, 2] }, { answer: '1302' }, { options: ['one'], answer: [0] }]) {
  assert.throws(() => grade([0], over), /Question o1/);
}

// 顯示：排成一句話，標點前面不空格；同字互換要判成對
assert.equal(V.answerText(q, [1, 3, 0, 2]), 'The photo captured her smile.');
assert.equal(V.answerText({ type: 'order', options: ['Yes', ',', 'I do', '.'] }, [0, 1, 2, 3]), 'Yes, I do.');
assert.equal(V.answerText(q, null), '（未作答）');
assert.equal(V.answerLines(q, [null, null, null, null], q.answer)[0].text, '（未作答）');
assert.equal(V.answerText(q, [1, null, 0, 2]), 'The photo ＿＿ her smile.');
assert.deepEqual(V.answerLines(q, [1, 3, 0, 2], q.answer), [{ label: '', text: 'The photo captured her smile.', correct: true }]);
assert.equal(V.answerLines(q, [3, 1, 0, 2], q.answer)[0].correct, false);
assert.equal(V.answerLines(Object.assign({ type: 'order' }, twin), [3, 1, 2, 0, 4], twin.answer)[0].correct, true);
assert.equal(V.answerLines(q, q.answer, undefined)[0].correct, null);

// 作答區：沒作答時照題目給的順序，做過就照學生排的順序；字塊文字要跳脫
const keys = html => [...html.matchAll(/data-k="(\d+)"/g)].map(m => Number(m[1]));
assert.deepEqual(keys(Order.html(q, undefined)), [0, 1, 2, 3]);
assert.deepEqual(keys(Order.html(q, [1, 3, 0, 2])), [1, 3, 0, 2]);
assert.deepEqual(keys(Order.html(q, [1, 1, 0, 2])), [0, 1, 2, 3]);
assert(Order.html({ options: ['<b>'] }, null).includes('&lt;b&gt;'));
assert(!Order.html(q, null, false).includes('disabled') && Order.html(q, null, true).includes('disabled'));
assert.deepEqual(Order.moved([0, 1, 2, 3], 3, 0), [3, 0, 1, 2]);
assert.deepEqual(Order.moved([0, 1, 2, 3], 0, 2), [1, 2, 0, 3]);
assert(Order.valid([2, 0, 1], 3) && !Order.valid([2, 0], 3) && !Order.valid([0, 0, 1], 3) && !Order.valid([], 0));

// 後端：試算表的欄位是文字，讀題、交卷、老師填學校答案都要能走完，而且答案不能傳給學生
const { handle } = require('./api');
let seq = 0;
const deps = { now: () => 1000 + seq, uuid: () => 'uid' + (++seq), sha256: String, gradeExam };
const sheets = {
  帳號: ['teacher', 'ann'].map(a => ({ account: a, token: a, role: a === 'teacher' ? 'teacher' : 'student', tokenExp: 999999 })),
  指派: [{ account: 'ann', exam: '會考' }], 文章: [], 學校答案: [], 作答紀錄: [],
  卷子: [{ id: 'p0', title: '句子重組', exam: '會考', questionIds: '["o1"]' }],
  會考: [Object.assign({}, q, { options: JSON.stringify(q.options), items: '', answer: '[1,3,0,2]', points: '2' })]
};
const db = {
  rows: name => structuredClone(sheets[name] || []),
  append(name, row) { sheets[name].push(structuredClone(row)); },
  update(name, key, value, patch) { Object.assign(sheets[name].find(r => r[key] === value), patch); return true; }
};
const call = (token, action, params) => handle(Object.assign({ token, action, paperId: 'p0' }, params), db, deps);
assert.deepEqual(call('ann', 'listExams').exams[0].types, ['order'], '學生頁靠這個決定要不要出現「句子重組」');
const paper = call('ann', 'getPaper');
assert(paper.ok, paper.error);
assert.deepEqual(paper.questions[0].options, q.options);
assert.equal(paper.questions[0].answer, undefined);
assert.equal(call('ann', 'submit', { mode: 'paper', answers: { o1: [1, 3, 0, 2] } }).score, 2);
assert.equal(call('ann', 'submit', { mode: 'paper', answers: { o1: [0, 1, 2, 3] } }).score, 0);
const save = (o1, revision) => call('teacher', 'saveSchoolAnswers', { account: 'ann', answers: { o1 }, revision });
assert.equal(save([1, 3, 0]).ok, false, '長度不對');
assert.equal(save([1, 3, 0, 9]).ok, false, '沒有這一塊');
assert.equal(save('1302').ok, false);
const half = save([1, null, null, null]);
assert(half.ok, half.error);
assert.equal(half.school.correctCount, 0);
assert.equal(save([1, 3, 0, 2], half.revision).school.correctCount, 1);

// 放下的位置：一排三塊（寬 40、200、40），第二排一塊
const box = (left, top, width) => ({ left, top, width, height: 48 });
const row = [box(0, 0, 40), box(48, 0, 200), box(256, 0, 40), box(0, 56, 80)];
assert.equal(Order.landing(row, 2, 200, 20), -1, '還沒過長字塊的中線，不動');
assert.equal(Order.landing(row, 2, 100, 20), 1, '過了中線才換到它前面');
assert.equal(Order.landing(row, 2, 5, 20), 0);
assert.equal(Order.landing(row, 0, 100, 20), -1);
assert.equal(Order.landing(row, 0, 200, 20), 1);
assert.equal(Order.landing(row, 0, 500, 20), 2, '拖到這排最右邊的空白處');
assert.equal(Order.landing(row, 3, 500, 20), -1, '本來就接在上一排後面');
assert.equal(Order.landing(row, 3, 60, 20), 1);
assert.equal(Order.landing(row, 0, 300, 80), 3, '拖到下一排的空白處');
assert.equal(Order.landing(row, 0, 10, 80), 2);
assert.equal(Order.landing(row, 1, 10, 300), -1, '離開字塊區就不動');
for (let from = 0; from < 4; from++) for (let x = -10; x < 400; x += 7) for (const y of [20, 80]) {
  // 換過去之後，同一個指標位置不能又換回來
  const to = Order.landing(row, from, x, y); if (to < 0) continue;
  const widths = Order.moved(row.map(b => b.width), from, to); let left = 0, top = 0;
  const after = widths.map(w => { if (left && left + w > 300) { left = 0; top += 56; } const b = box(left, top, w); left += w + 8; return b; });
  assert.notEqual(Order.landing(after, to, x, y), from, `來回跳 ${from}→${to} x=${x} y=${y}`);
}

// 學生頁要載入作答區、電腦命題要能勾這個題型；拖拉套件不能一開始就下載
const page = fs.readFileSync('index.html', 'utf8');
assert(page.indexOf('src="order.js') > 0 && page.indexOf('src="order.js') < page.indexOf('src="exam.js'));
assert(page.includes("order: '句子重組'") && !page.includes('src="dnd-kit.js'));

