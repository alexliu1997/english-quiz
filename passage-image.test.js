'use strict';
// node passage-image.test.js — 題組文章的圖：作答頁和結果頁都要顯示，沒圖時不出 <img>
const assert = require('node:assert/strict');
global.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1280 };
require('./exam.js');
global.QuizView = require('./view-utils.js');
const result = require('./result-view.js');

const withImg = { id: 'p1', title: 'Menu <A>', text: 'Look at the menu.', image: 'images/papers/c112p1.png' };
const noImg = { id: 'p2', title: 'Story', text: 'Once upon a time.' };
const questions = [
  { id: 'q1', type: 'single', options: ['A', 'B'], stem: 'Q1', passageId: 'p1', image: 'images/papers/q1.png' },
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
  const image = el.innerHTML.match(/<img [^>]*class="qe-passage-img"[^>]*>/);
  assert(image, 'passage image at width ' + width);
  for (const attr of ['alt="Menu &lt;A&gt;"', 'src="' + withImg.image + '"',
    'data-zoom="' + withImg.image + '"', 'tabindex="0"', 'role="button"']) {
    assert(image[0].includes(' ' + attr), 'missing passage attribute ' + attr);
  }
  assert(!el.innerHTML.includes('target="_blank"'), 'no new tab');
  checks += 7;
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
  assert(el.innerHTML.includes('data-zoom="images/papers/q1.png"'), 'result question image zoomable');
  checks += 1;
  checks += 3;
}
// ---- 同頁放大：點 data-zoom 圖打開，點圖片上不關，點暗底 / × / Esc 關，背景不捲 ----
function fakeDoc() {
  const listeners = {};
  const doc = {
    body: { style: { overflow: '' }, children: [],
      appendChild(n) { n.parentNode = this; this.children.push(n); } },
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    removeEventListener(t, fn) { listeners[t] = (listeners[t] || []).filter(f => f !== fn); },
    fire(t, e) { (listeners[t] || []).slice().forEach(f => f(e)); },
    createElement() {
      const own = {};
      return { classList: { toggle(name) { this[name] = !this[name]; } }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; },
        addEventListener(t, fn) { own[t] = fn; }, fire(t, e) { own[t](e); } };
    }
  };
  doc.body.removeChild = function (n) { this.children = this.children.filter(c => c !== n); n.parentNode = null; };
  return doc;
}
const V2 = require('./view-utils.js');
const doc = fakeDoc();
const lb = V2.setupLightbox(doc);
assert.equal(V2.setupLightbox(doc), lb, 'installed once per document');
let prevented = false;
const img = { getAttribute: k => ({ 'data-zoom': 'images/papers/c112p3.png', alt: 'Chart "x"' })[k] };
doc.fire('click', { target: img, preventDefault() { prevented = true; } });
assert(lb.isOpen() && prevented, 'click on zoomable image opens overlay');
const box = doc.body.children[0];
assert.equal(box.className, 'qz-lightbox');
assert(box.innerHTML.includes('src="images/papers/c112p3.png"') && box.innerHTML.includes('alt="Chart &quot;x&quot;"'), 'overlay shows escaped picture');
assert.equal(doc.body.style.overflow, 'hidden', 'page behind does not scroll');
box.fire('click', { target: { className: 'qz-lightbox-img' } });
assert(box.classList.original);
assert(lb.isOpen(), 'click on the picture itself keeps it open');
box.fire('click', { target: box });
assert(!lb.isOpen() && doc.body.children.length === 0, 'click outside the picture closes');
assert.equal(doc.body.style.overflow, '', 'scroll restored');
doc.fire('click', { target: img });
doc.body.children[0].fire('click', { target: { className: 'qz-lightbox-x' } });
assert(!lb.isOpen(), 'close button closes');
doc.fire('click', { target: img });
doc.fire('keydown', { key: 'Enter', target: box });
assert(lb.isOpen(), 'other keys ignored');
doc.fire('keydown', { key: 'Escape', target: box, preventDefault() {} });
assert(!lb.isOpen(), 'Esc closes');
doc.fire('click', { target: { getAttribute: () => null } });
assert(!lb.isOpen(), 'plain clicks do nothing');
checks += 15;

console.log('passage image PASS (' + checks + ' checks)');
