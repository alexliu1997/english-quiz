'use strict';
// 計時：分頁被降速或手機切到背景時，倒數要照實際經過的時間扣，不能每次只扣 1 秒。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function element() {
  return {style:{}, classList:{toggle(){}}, setAttribute(){}, addEventListener(k,f){this[k]=f;},
    removeEventListener(k){delete this[k];}, querySelector(k){ return k === '[data-timer]' ? (this[k] ||= element()) : null; },
    querySelectorAll(){return [];}};
}
function setup() {
  let now = 1000000, tick = null, visible = null;
  const doc = element();
  doc.visibilityState = 'visible';
  doc.addEventListener = (k, f) => { if (k === 'visibilitychange') visible = f; };
  doc.removeEventListener = (k) => { if (k === 'visibilitychange') visible = null; };
  doc.createElement = element;
  const win = element(); win.innerWidth = 390;
  const store = new Map();
  const context = {window: win, document: doc,
    Date: {now: () => now},
    localStorage: {getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k)},
    setInterval(fn) { tick = fn; return 1; }, clearInterval() { tick = null; },
    setTimeout(fn) { fn(); return 1; }, clearTimeout() {}};
  vm.runInNewContext(fs.readFileSync('exam.js', 'utf8'), context);
  return {win, store, advance(ms) { now += ms; },
    tick() { if (tick) tick(); }, visible() { if (visible) visible(); },
    get hasTimer() { return !!tick; }, get hasVisible() { return !!visible; }};
}
const questions = [{type:'single', id:'x', options:['a','b']}];

// 1. 分頁被降速：計時器 30 秒後才跑一次，倒數要扣 30 秒。
{
  const t = setup(); let sent = 0;
  t.win.QuizExam.mount(element(), {timer:{enabled:true, minutes:1}, questions,
    resumeKey:'r', attemptId:'a1', onSubmit(){ sent++; }});
  t.advance(30000); t.tick();
  assert.equal(JSON.parse(t.store.get('r')).remainSec, 30);
  assert.equal(sent, 0);
  // 2. 從背景回來時已超過時間：不等下一次計時器，馬上自動交卷一次。
  t.advance(45000); t.visible();
  assert.equal(sent, 1);
  assert.equal(t.hasTimer, false);
  assert.equal(t.hasVisible, false);
  t.tick(); t.visible();
  assert.equal(sent, 1);
}
// 3. 從背景回來但不到 1 秒：不扣時間。
{
  const t = setup();
  t.win.QuizExam.mount(element(), {timer:{enabled:true, minutes:1}, questions, resumeKey:'r', attemptId:'a1'});
  t.advance(400); t.visible();
  assert.equal(JSON.parse(t.store.get('r')).remainSec, 60);
  t.advance(600); t.tick();
  assert.equal(JSON.parse(t.store.get('r')).remainSec, 59);
}
// 4. 離開作答頁（卸載）後計時停止，不會在背景自動交卷，也不會再覆寫續做資料。
{
  const t = setup(); let sent = 0;
  const stop = t.win.QuizExam.mount(element(), {timer:{enabled:true, minutes:1/60}, questions,
    resumeKey:'r', attemptId:'a1', onSubmit(){ sent++; }});
  const before = t.store.get('r');
  stop();
  t.advance(5000); t.tick(); t.visible();
  assert.equal(sent, 0);
  assert.equal(t.store.get('r'), before);
}
// 5. 沒開續做：作答後離開要先提醒；交卷後或有續做時不提醒。
{
  const t = setup();
  const noResume = t.win.QuizExam.mount(element(), {questions});
  assert.equal(noResume.hasUnsavedAnswers(), false);
  const ev = {preventDefault(){ this.blocked = true; }};
  t.win.beforeunload(ev);
  assert.equal(ev.blocked, undefined);
  noResume();
  const t2 = setup();
  const root = element();
  let clickAnswer = null;
  root.querySelectorAll = k => k === '[data-single]' && !clickAnswer
    ? [{getAttribute: () => '0', addEventListener(_, f){ clickAnswer = f; }}] : [];
  const stop = t2.win.QuizExam.mount(root, {questions, onSubmit(){}});
  clickAnswer();
  assert.equal(stop.hasUnsavedAnswers(), true);
  const ev2 = {preventDefault(){ this.blocked = true; }};
  t2.win.beforeunload(ev2);
  assert.equal(ev2.blocked, true);
  const withResume = setup().win.QuizExam.mount(element(), {questions, resumeKey:'r'});
  assert.equal(withResume.hasUnsavedAnswers(), false);
  stop();
  assert.equal(stop.hasUnsavedAnswers(), false);
}
// 6. 手機叫出鍵盤造成的 resize 不重畫（填空框才不會失去焦點）；跨過 768 才重畫。
{
  const t = setup();
  const root = element();
  t.win.QuizExam.mount(root, {questions:[{type:'fill', id:'f'}]});
  const first = root.innerHTML;
  root.innerHTML = 'kept';
  t.win.innerWidth = 380; t.win.resize();
  assert.equal(root.innerHTML, 'kept');
  t.win.innerWidth = 1024; t.win.resize();
  assert.notEqual(root.innerHTML, 'kept');
  assert.notEqual(first, root.innerHTML);
}
console.log('Timer PASS');
