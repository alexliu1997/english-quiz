'use strict';
// 作答中按瀏覽器上一頁（hashchange）：沒開續做又有作答時要先確認；取消就留在作答頁。
const fs = require('fs');
const vm = require('vm');
const assert = require('node:assert/strict');
const read = f => fs.readFileSync(f, 'utf8');
const page = read('index.html').split('<script>')[1].split('</script>')[0];

function setup(resume) {
  const values = new Map();
  const store = {getItem: k => values.has(k) ? values.get(k) : null,
    setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k)};
  const nodes = {}, events = {}, calls = [];
  let answer = null;
  function node(id) {
    return nodes[id] ||= {
      querySelectorAll: s => id === 'examMount' && s === '[data-single]' && !answer
        ? [{getAttribute: () => '0', addEventListener(_, fn) { answer = fn; }}] : [],
      querySelector: () => null,
      addEventListener: (name, fn) => { node(id)[name] = fn; },
      insertAdjacentHTML() {}
    };
  }
  const API = {init() {}, getToken: () => 'mock',
    call(action) { calls.push(action); return new Promise(() => {}); }};
  let confirmAnswer = false, asked = 0;
  const ctx = vm.createContext({
    document: {getElementById: node, body: {appendChild() {}}, createElement: () => node('x')},
    location: {search: '?mock=1', hash: '#take', replace(h) { this.hash = h; }},
    crypto: require('crypto'), localStorage: store, sessionStorage: store,
    QuizMock: API, QuizView: {esc: String}, QuizResult: {render() {}},
    confirm: () => { asked++; return confirmAnswer; },
    removeEventListener() {}, URLSearchParams, clearTimeout, clearInterval, setInterval, setTimeout,
    addEventListener: (n, fn) => { events[n] = fn; }
  });
  ctx.window = ctx;
  vm.runInContext(read('exam.js'), ctx);
  vm.runInContext(page.slice(0, page.lastIndexOf('render();')), ctx);
  values.set('quizUser', JSON.stringify({account: 'A'}));
  values.set('quizPrefs', JSON.stringify({timer: false, resume}));
  ctx.session = {mode: 'paper', paperId: 'one', questions: [{id: 'q', type: 'single', options: ['A']}]};
  ctx.render();
  return {ctx, events, calls, values, answer: () => answer(), get asked() { return asked; },
    set confirmAnswer(v) { confirmAnswer = v; }};
}

// 1. 沒開續做、有作答：按上一頁先問；取消就把網址改回 #take，作答頁不卸載。
{
  const t = setup(false);
  t.answer();
  const stop = t.ctx.stopExam;
  t.ctx.location.hash = '#home';
  t.events.hashchange();
  assert.equal(t.asked, 1);
  assert.equal(t.ctx.location.hash, '#take');
  assert.equal(t.ctx.stopExam, stop);
  assert.equal(t.calls.length, 0);
  // 瀏覽器改回 #take 時又觸發一次 hashchange：不再問、不重畫。
  t.events.hashchange();
  assert.equal(t.asked, 1);
  assert.equal(t.ctx.stopExam, stop);
  assert.equal(stop.hasUnsavedAnswers(), true);
  // 2. 確定離開：卸載作答頁並換到首頁。
  t.confirmAnswer = true;
  t.ctx.location.hash = '#records';
  t.events.hashchange();
  assert.equal(t.asked, 2);
  assert.equal(t.ctx.location.hash, '#records');
  assert.equal(stop.hasUnsavedAnswers(), false);
  assert.deepEqual(t.calls, ['mySubmissions']);
}
// 3. 還沒作答、或有開續做：直接離開，不問。
for (const resume of [false, true]) {
  const t = setup(resume);
  if (resume) t.answer();
  t.ctx.location.hash = '#home';
  t.events.hashchange();
  assert.equal(t.asked, 0);
  assert.equal(t.ctx.location.hash, '#home');
  assert.deepEqual(t.calls, ['listExams']);
}
// 4. 老師頁不再出現「試卷」。
assert.doesNotMatch(read('teacher.html'), /試卷/);
console.log('Back confirm PASS');
