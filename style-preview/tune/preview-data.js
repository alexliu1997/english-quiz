'use strict';
// 改用頁面自己的暫存，兩種情況：瀏覽器不給用 localStorage；截圖時（?shot=1）好幾格同時開，不要互相影響
if (/[?&]shot=1/.test(location.search) || !(function () {
  try { localStorage.setItem('pvTest', '1'); localStorage.removeItem('pvTest'); return true; } catch (e) { return false; }
}())) (function () {
  var m = {};
  function set(k, v) { m[k] = String(v); }
  var box = { getItem: function (k) { return k in m ? m[k] : null; }, setItem: set, removeItem: function (k) { delete m[k]; } };
  Object.defineProperty(window, 'localStorage', { value: box, configurable: true });
}());
// 預覽用的示範資料：題目、文章都是自己寫的，帳號是假的。交給 mock-api.js 的 seed() 用。
window.PREVIEW_SEED = function () {
  function q(id, exam, type, stem, extra) {
    return Object.assign({ id: id, exam: exam, type: type, stem: stem, image: '', options: [], items: [], answer: null,
      explanation: '', difficulty: 2, skill: '字彙', passageId: '', points: 1 }, extra);
  }
  function paper(id, exam, title, n, min, category) {
    return { id: id, exam: exam, title: title, questionIds: ids.slice(0, n), timeLimitMin: min, category: category };
  }
  var ids = ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8'];
  return {
    seq: 100,
    accounts: [
      { account: 'student01', password: '123456', name: '同學', role: 'student', token: '', createdAt: 1797000000000 }
    ],
    assigns: ['會考', '學測', 'SAT', '多益', '雅思'].map(function (e) { return { account: 'student01', exam: e }; }),
    passages: [{
      id: 'vp1', title: 'The Umbrella Stand',
      text: 'Last winter, a small wooden stand appeared next to a bus stop on Rainbow Street. It held eight old umbrellas and a note: “Take one when it rains. Bring it back when it’s dry.” Nobody knew who had put it there.\n\n' +
        'At first, the umbrellas disappeared quickly, and only two came back. Many people thought the idea had failed. Then a boy tied a blue ribbon on each umbrella so that no one would take it for their own. A shop owner began to fix the broken ones for free.\n\n' +
        'By spring, the stand held more than thirty umbrellas. The note was still there, but someone had added a new line under it: “Leave one, too, if you can.”\n\n【註】\nribbon 緞帶\nfor free 免費'
    }],
    questions: [
      q('v1', '會考', 'single', 'What is the reading mainly about?', { passageId: 'vp1', skill: '主旨',
        options: ['How a kind idea grew with people’s help', 'Why bus stops need more seats', 'How to fix a broken umbrella at home', 'Why people forget things on the bus'],
        answer: 0, explanation: '全文從八把傘講到三十多把傘，重點是大家一起幫忙，讓這個點子越做越好。' }),
      q('v2', '會考', 'single', 'Why did the boy tie a ribbon on each umbrella?', { passageId: 'vp1', skill: '細節',
        options: ['To make the old umbrellas look new', 'To help people know they were for sharing', 'To show which ones were broken', 'To thank the shop owner'],
        answer: 1, explanation: '第二段 so that no one would take it for their own：綁上緞帶，大家才不會誤以為是自己的傘。' }),
      q('v3', '會考', 'single', 'What can we learn from the new line on the note?', { passageId: 'vp1', skill: '推論',
        options: ['People must pay for the umbrellas.', 'The stand will move to another street.', 'People can give umbrellas, not just take them.', 'The umbrellas should come back sooner.'],
        answer: 2, explanation: 'Leave one, too：除了借傘，也歡迎留下一把傘給別人用。' }),
      q('v4', '會考', 'single', 'My sister ___ piano lessons since she was six.', { skill: '文法',
        options: ['takes', 'took', 'is taking', 'has taken'], answer: 3,
        explanation: 'since she was six 表示從過去持續到現在，用現在完成式 has taken。' }),
      q('v5', '會考', 'single', 'The soup is too hot. Let it ___ for a few minutes.', { skill: '字彙', difficulty: 1,
        options: ['cool', 'boil', 'burn', 'melt'], answer: 0, explanation: 'cool 當動詞是「變涼」。' }),
      q('v6', '會考', 'fill', 'Fill in the blank: We missed the last bus, ___ we had to walk home.', { skill: '文法', answer: 'so|and so',
        explanation: '前後是因果關係：錯過末班車，所以走路回家。' }),
      q('v7', '會考', 'order', '你知道最近的書店在哪裡嗎？', { skill: '文法', difficulty: 3,
        options: ['the nearest bookstore', 'know', 'is?', 'Do you', 'where'], answer: [3, 1, 4, 0, 2],
        explanation: '問句放進句子裡時，用「主詞＋動詞」的順序：where the nearest bookstore is。' }),
      q('v8', '會考', 'match', 'Match each word with its meaning.', { skill: '字彙',
        items: ['brave', 'quiet', 'generous'], options: ['大方的', '安靜的', '勇敢的'], answer: [2, 1, 0],
        explanation: 'brave 勇敢的、quiet 安靜的、generous 大方的。' })
    ],
    papers: [
      paper('pv-k1', '會考', '考古題示範卷', 8, 20, '考古題'),
      paper('pv-k2', '會考', '考古題示範卷二', 7, 18, '考古題'),
      paper('pv-m1', '會考', '閱讀模擬卷', 8, 20, '模擬題'),
      paper('pv-m2', '會考', '文法模擬卷', 6, 12, '模擬題'),
      paper('pv-g1', '學測', '學測模擬卷', 8, 25, '模擬題'),
      paper('pv-g2', '學測', '學測考古題示範卷', 8, 25, '考古題'),
      paper('pv-s1', 'SAT', 'Practice 1', 8, 30, '模擬題'),
      paper('pv-t1', '多益', '多益模擬卷', 8, 20, '模擬題'),
      paper('pv-i1', '雅思', '雅思閱讀模擬卷', 8, 30, '模擬題')
    ],
    submissions: []
  };
};
// 六次作答紀錄，由舊到新，讓首頁的得分率圖和批改頁有東西可看
window.PREVIEW_TRIES = [
  { paper: 'pv-m2', days: 16, answers: { v1: 1, v2: 1, v3: 0, v4: 0, v5: 0, v6: 'but' } },
  { paper: 'pv-k2', days: 13, answers: { v1: 0, v2: 1, v3: 1, v4: 0, v5: 0, v6: 'and' } },
  { paper: 'pv-m2', days: 10, answers: { v1: 0, v2: 1, v3: 2, v4: 1, v5: 2, v6: 'so' } },
  { paper: 'pv-m1', days: 6, answers: { v1: 0, v2: 1, v3: 2, v4: 1, v5: 0, v6: 'so', v8: [2, 1, 0] } },
  { paper: 'pv-k2', days: 3, answers: { v1: 0, v2: 1, v3: 2, v4: 3, v5: 0, v6: 'so', v7: [3, 1, 4, 2, 0] } },
  { paper: 'pv-m1', days: 1, answers: { v1: 0, v2: 0, v3: 2, v4: 3, v5: 0, v6: '', v7: [3, 1, 4, 0, 2], v8: [2, 1, 0] } }
];
