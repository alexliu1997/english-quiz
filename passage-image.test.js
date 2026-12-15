'use strict';
// node passage-image.test.js — 題組文章的圖：作答頁和結果頁都要顯示，沒圖時不出 <img>
const assert = require('node:assert/strict');
global.window = { addEventListener() {}, innerWidth: 1280 };
require('./exam.js');
global.QuizView = require('./view-utils.js');
const result = require('./result-view.js');

const withImg = { id: 'p1', title: 'Menu <A>', text: 'Look at the menu.', image: 'images/papers/c112p1.png' };
const noImg = { id: 'p2', title: 'Story', text: 'Once upon a time.' };
const questions = [
  { id: 'q1', type: 'single', options: ['A', 'B'], stem: 'Q1', passageId: 'p1' },
  { id: 'q2', type: 'single', options: ['A', 'B'], stem: 'Q2', passageId: 'p2' }
];

let checks = 0;
for (const width of [390, 1280]) {
  window.innerWidth = width;
  const events = {};
  const el = {
    querySelectorAll: () => [],
    querySelector: key => ({ addEventListener(type, fn) { events[key] = fn; }, getAttribute: () => '' })
  };
  const stop = window.QuizExam.mount(el, { questions, passages: [withImg, noImg] });
  assert(el.innerHTML.includes('<img class="qe-passage-img" alt="Menu &lt;A&gt;" src="images/papers/c112p1.png">'),
    'exam page shows passage image (' + width + ')');
  assert(el.innerHTML.includes('<a class="qe-img-link" href="images/papers/c112p1.png" target="_blank" rel="noopener">'),
    'tapping the image opens the full picture');
  checks += 1;
  assert(el.innerHTML.indexOf('qe-passage-img') < el.innerHTML.indexOf('Look at the menu.'),
    'image sits above passage text');
  events['[data-next]']();
  assert(el.innerHTML.includes('Once upon a time.'), 'moved to second passage');
  assert(!el.innerHTML.includes('qe-passage-img'), 'no image tag when passage has none');
  stop();
  checks += 4;
}

const el = {};
const data = {
  score: 0, maxScore: 2, bySkill: {},
  questions, passages: [withImg, noImg], answers: {},
  results: [
    { id: 'q1', correct: false, earned: 0, max: 1, given: null, expected: 0 },
    { id: 'q2', correct: false, earned: 0, max: 1, given: null, expected: 1 }
  ]
};
for (const printable of [false, true]) {
  result.render(el, data, { printable });
  assert.equal((el.innerHTML.match(/class="qr-passage-img"/g) || []).length, 1, 'result page shows the one passage image');
  assert(el.innerHTML.includes('src="images/papers/c112p1.png"'), 'result image src');
  assert(!el.innerHTML.includes('<A>'), 'title escaped');
  checks += 3;
}
console.log('passage image PASS (' + checks + ' checks)');
