'use strict';
// node view-utils.test.js
const assert = require('assert');
const V = require('./view-utils.js');

let n = 0;
function eq(actual, expected, msg) { assert.deepStrictEqual(actual, expected, msg); n++; }

// 1. fmtClock
eq(V.fmtClock(0), '00:00');
eq(V.fmtClock(65), '01:05');
eq(V.fmtClock(4500), '75:00');
eq(V.fmtClock(-5), '00:00');

// 2. pct
eq(V.pct(1, 4), 25);
eq(V.pct(2, 3), 67);
eq(V.pct(0, 0), 0);

// 3. bySkillRows：百分比低到高、同分依名稱
eq(V.bySkillRows({ '字彙': { earned: 3, max: 4 }, '推論': { earned: 1, max: 4 }, '主旨': { earned: 1, max: 4 } }),
  [
    { skill: '主旨', earned: 1, max: 4, percent: 25 },
    { skill: '推論', earned: 1, max: 4, percent: 25 },
    { skill: '字彙', earned: 3, max: 4, percent: 75 }
  ]);
eq(V.bySkillRows(null), []);

// 4. answerText：single 顯示選項文字、未作答、fill 多種寫法
const single = { type: 'single', options: ['甲', '乙', '丙'] };
eq(V.answerText(single, 1), '乙');
eq(V.answerText(single, null), '（未作答）');
eq(V.answerText({ type: 'fill' }, 'despite|in spite of'), 'despite／in spite of');
eq(V.answerText({ type: 'fill' }, ''), '（未作答）');

// 5. answerLines：match 每個 item 一列、逐項對錯
const match = { type: 'match', items: ['brave', 'fast'], options: ['快速的', '勇敢的'] };
eq(V.answerLines(match, [1, 1], [1, 0]), [
  { label: 'brave', text: '勇敢的', correct: true },
  { label: 'fast', text: '勇敢的', correct: false }
]);
eq(V.answerLines(match, [], [1, 0])[0].text, '（未作答）');
// fill 大小寫/空白不敏感
eq(V.answerLines({ type: 'fill' }, ' Despite ', 'despite|in spite of')[0].correct, true);

// 6. sortSubmissions：新到舊、不改原陣列
const list = [{ id: 'a', submittedAt: 100 }, { id: 'b', submittedAt: 300 }, { id: 'c', submittedAt: 200 }];
eq(V.sortSubmissions(list).map(s => s.id), ['b', 'c', 'a']);
eq(list.map(s => s.id), ['a', 'b', 'c']);

// 7. fmtDate / fmtScore / splitTags / esc
eq(V.fmtDate('not-a-date'), '');
assert(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/.test(V.fmtDate(1797213271527))); n++;
eq(V.fmtScore(8), '8');
eq(V.fmtScore(7.5), '7.5');
eq(V.splitTags('字彙, 推論， 主旨、'), ['字彙', '推論', '主旨']);
eq(V.splitTags(''), []);
eq(V.esc('<a href="x">&\''), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');

// 8. splitGlossary：【註】之後每行一個單字
eq(V.splitGlossary('Hello.\n\n【註】\nIcelander 冰島人\nproduct 商品\n'),
  { body: 'Hello.', notes: ['Icelander 冰島人', 'product 商品'] });
eq(V.splitGlossary('No notes here.'), { body: 'No notes here.', notes: [] });
eq(V.splitGlossary(''), { body: '', notes: [] });
eq(V.splitGlossary('A 【註】 inline\n\nB'), { body: 'A 【註】 inline\n\nB', notes: [] });

// 9. orderPapers：沒做過的在前，做過的在後，各自保持原順序
const papers = [{ id: 'g115' }, { id: 'g114' }, { id: 'c115' }, { id: 'g113' }];
const subs = [
  { mode: 'paper', paperId: 'g115' }, { mode: 'paper', paperId: 'g115' },
  { mode: 'auto', paperId: '' }, { mode: 'paper', paperId: 'c115' }
];
eq(V.orderPapers(papers, subs).map(r => r.paper.id + (r.done ? '*' : '')),
  ['g114', 'g113', 'g115*', 'c115*']);
eq(V.orderPapers(papers, null).map(r => r.done), [false, false, false, false]);
eq(V.orderPapers([], subs), []);
eq(papers.map(p => p.id), ['g115', 'g114', 'c115', 'g113']);

// 10. paperCategory：category 欄優先，空白時看名稱
eq(V.paperCategory({ title: 'x', category: '考古題' }), '考古題');
eq(V.paperCategory({ title: '115 學年度學測英文考古題', category: '模擬題' }), '模擬題');
eq(V.paperCategory({ title: '115 學年度學測英文考古題', category: '' }), '考古題');
eq(V.paperCategory({ title: '115 學年度學測英文考古題' }), '考古題');
eq(V.paperCategory({ title: '學測模擬卷一', category: ' ' }), '模擬題');
eq(V.paperCategory({ title: '仿真卷', category: '模擬考' }), '模擬題');

// examLabel：只改顯示名稱
eq(V.examLabel('SAT'), 'SAT（R&W）');
eq(V.examLabel('學測'), '學測');
eq(V.examLabel(''), '');
eq(V.examLabel(undefined), '');
eq(V.examLabel(null), '');
eq(V.examLabel('constructor'), 'constructor');

// reviewSections：每位學生一區（上傳新到舊、沒日期最後），名單空白的進「共用卷子」
{
  const exams = [
    { exam: '會考', papers: [
      { id: 'old', title: '舊段考', students: ['ann'], uploadedAt: 100 },
      { id: 'past', title: '考古題', students: [] },
      { id: 'nodate', title: '沒日期', students: ['ann'] },
      { id: 'new', title: '新段考', students: ['ann', 'ghost'], uploadedAt: 300 }
    ] },
    { exam: 'SAT', papers: [{ id: 'sat', title: 'Mock', uploadedAt: 999 }] }
  ];
  const secs = V.reviewSections(exams, [{ account: 'ann', name: '安' }, { account: 'ben', name: '本' }]);
  eq(secs.map(s => s.label), ['安（ann）', '本（ben）', 'ghost（找不到這個帳號）', '共用卷子']);
  eq(secs[0].papers.map(p => p.id), ['new', 'old', 'nodate']);
  eq(secs[1].papers, []);
  eq(secs[2].papers.map(p => p.id), ['new']);
  eq(secs[3].shared, true);
  eq(secs[3].papers.map(p => p.id), ['past', 'sat']);
  eq(secs[3].papers[1].label, 'SAT（R&W） · Mock');
  eq(V.reviewSections([], []).map(s => s.label), ['共用卷子']);
}

console.log('ALL PASS (' + n + ' assertions)');

// 找不到帳號的區塊要標 missing，老師頁才會說明原因
{
  const secs = V.reviewSections([{exam:'x', papers:[{id:'p', category:'學校考卷', students:['ghost']}]}], []);
  const g = secs.find(s => s.account === 'ghost');
  if (!g || g.missing !== true) throw new Error('missing account section must be flagged');
  console.log('reviewSections missing PASS');
}
