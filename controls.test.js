'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const V = require('./view-utils');
global.QuizView = V;
const result = require('./result-view');
for (const page of ['index.html','teacher.html']) {
  const source = fs.readFileSync(page,'utf8');
  for (const file of ['view-utils.js','result-view.js','exam.css',...(page==='index.html'?['exam.js']:[])]) {
    assert(source.includes(file+'?v='));
  }
  if (page==='index.html') {
    assert.equal(source.split('V.esc(V.examLabel(exam))').length-1,2);
    assert(source.includes('V.esc(V.examLabel(s.exam))'));
  }
}
const el = {};
result.render(el, {passages:[{id:'p',title:'a',text:'abc',image:'p.png'}],
  questions:[{id:'x',passageId:'p'}],results:[{id:'x',earned:0,max:1}]});
assert(el.innerHTML.includes('點圖可放大'));
assert(el.innerHTML.includes('tabindex="0"'));
function element() {
  return {style:{}, setAttribute(){}, addEventListener(k,f){this[k]=f;},
    removeEventListener(k){delete this[k];}, showModal(){this.open=true;},
    close(){this.open=false;},remove(){this.removed=true;},
    querySelector(k){return this[k] ||= {};},querySelectorAll(){return [];}};
}
let modal, tick, sent=0;
const doc = element();
doc.body = {style:{}, appendChild(box){modal=box;box.parentNode=this;},removeChild(box){box.remove();}};
doc.createElement = element;
const win = element();
win.innerWidth=390;
const context = {window:win,document:doc,setInterval(fn){tick=fn;return 1;},clearInterval(){},clearTimeout(){}};
vm.runInNewContext(fs.readFileSync('exam.js','utf8'),context);
const root=element();
root.querySelector = k => k === "[data-submit]" ? (root[k] ||= element()) : null;
const cleanup=win.QuizExam.mount(root,{timer:{enabled:true,minutes:1/60},questions:[{type:'single',id:'x',options:['a']}],onSubmit(){sent++;}});
for(const cancel of [()=>modal.cancel({preventDefault(){}}),()=>modal.click({target:modal}),()=>modal['[data-cancel]'].onclick()]){
  root['[data-submit]'].click();
  assert(modal.open);
  cancel();
  assert(modal.removed);
  assert.equal(sent,0);
}
root['[data-submit]'].click();
tick();
assert(modal.removed);
assert.equal(sent,1);
cleanup();
for (const mode of ['no showModal', 'no close', 'showModal throws', 'close throws', 'showModal and close throw']) {
  doc.createElement = () => {
    const box = element();
    if (mode === 'no showModal') delete box.showModal;
    if (mode === 'no close') delete box.close;
    if (mode === 'showModal throws' || mode === 'showModal and close throw') {
      box.showModal = () => { throw new Error(mode); };
    }
    if (mode === 'close throws' || mode === 'showModal and close throw') {
      box.close = () => { throw new Error(mode); };
    }
    return box;
  };
  let deliveries = 0;
  let accept = false;
  win.confirm = message => {
    assert.match(message, /1 題未作答/);
    return accept;
  };
  const mount = () => win.QuizExam.mount(root, {
    timer: {enabled:true, minutes:1/60},
    questions: [{type:'single', id:'x', options:['a']}],
    onSubmit() { deliveries++; }
  });
  let stop = mount();
  root['[data-submit]'].click();
  assert.equal(deliveries, 0);
  if (mode === 'showModal throws' || mode === 'showModal and close throw') assert(modal.removed);
  if (mode === 'close throws') {
    // 視窗有開；按「再檢查一下」時 close() 拋錯，視窗仍要移除，之後還能再開
    assert(modal.open);
    const first = modal;
    modal['[data-cancel]'].onclick();
    assert(first.removed);
    root['[data-submit]'].click();
    assert(modal !== first && modal.open);
    modal['[data-cancel]'].onclick();
    assert(modal.removed);
  }
  accept = true;
  root['[data-submit]'].click();
  tick();
  assert.equal(deliveries, 1);
  stop();
  accept = false;
  stop = mount();
  root['[data-submit]'].click();
  tick();
  assert.equal(deliveries, 2);
  stop();
}
doc.createElement = element;
const light=V.setupLightbox(doc);
const img={matches:()=>true,click(){doc.click({target:this});},getAttribute:()=> 'image.png'};
doc.keydown({target:img,key:'Enter',preventDefault(){}});
assert(light.isOpen());
let zoom=false;
modal.classList={toggle(k){assert.equal(k,'original');zoom=!zoom;}};
const event={target:{className:'qz-lightbox-img'}};
modal.click(event);
assert(zoom);
modal.click(event);
assert(!zoom);
doc.keydown({key:'Escape',preventDefault(){}});
assert(!light.isOpen());
console.log('Controls PASS');
