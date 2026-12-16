const assert=require('node:assert/strict');
global.window={addEventListener(){},removeEventListener(){}};
require('./exam.js');
for(const width of [320,360,390,767,768,769,1280]){
  window.innerWidth=width;
  const events={};
  const el={querySelectorAll:()=>[],querySelector:key=>({addEventListener(type,fn){events[key]=fn},getAttribute:()=>''})};
  const questions=Array.from({length:43},(_,i)=>({id:String(i),type:'single',options:['A','B'],stem:'Question '+i}));
  const stop=window.QuizExam.mount(el,{questions});
  assert.equal(el.innerHTML.includes('<details class="qe-picker">'),width<=768);
  assert.equal((el.innerHTML.match(/data-jump=/g)||[]).length,43);
  events['[data-next]']();
  assert(el.innerHTML.includes('Question 1'));
  if(width<=768)assert(el.innerHTML.includes('第 2 / 43 題'));
  events['[data-prev]']();
  assert(el.innerHTML.includes('Question 0'));
  stop();
}
console.log('43-question navigation PASS');
