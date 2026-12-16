'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {handle} = require('./api');
const V = global.QuizView = require('./view-utils');
const result = require('./result-view');
const read = file => fs.readFileSync(file, 'utf8');
let seq = 0;
const deps = {
  now: () => 1000 + seq, uuid: () => 'uid' + (++seq), sha256: String,
  gradeExam: require('./grading').gradeExam
};
const sheets = {
  帳號: ['teacher','ann','ben'].map(account => ({
    account, token:account, role:account === 'teacher' ? 'teacher' : 'student', tokenExp:999999
  })),
  指派:[{account:'ann',exam:'會考'}],
  卷子:['學校考卷','考古題','模擬題'].map((category,i) => ({
    id:'p'+i, category, title:'考古題字樣', exam:'會考', questionIds:['a','b','c']
  })),
  會考:['a','b','c'].map(id => ({id,stem:'題目'+id,type:'single',answer:0,options:['yes','no'],
    explanation:'解說',passageId:'reading',image:'question.png',points:2})),
  文章:[{id:'reading',text:'短文',image:'reading.png'}], 學校答案:[], 作答紀錄:[]
};
const db = {
  rows: name => structuredClone(sheets[name] || []),
  append(name,row) { sheets[name].push(structuredClone(row)); },
  update(name,key,value,patch) {
    const row = sheets[name].find(item => item[key] === value);
    assert(row);
    Object.assign(row,patch);
    return true;
  }
};
function call(token,action,params={}) {
  return handle({token,action,paperId:'p0',...params},db,deps);
}
const papers = call('ann','listExams').exams[0].papers;
assert.deepEqual(papers.map(V.paperCategory),['學校考卷','考古題','模擬題']);
assert.deepEqual(call('ben','listExams').exams,[]);
assert.equal(call('ben','getPaper').ok,false);
assert.equal(call('ben','submit',{mode:'paper'}).ok,false);
assert.equal(call('ann','getPaper').questions[0].answer,undefined);
for (const action of ['reviewPaper','saveSchoolAnswers']) {
  assert.equal(call('ann',action,{account:'ann',answers:{}}).ok,false);
}
const get = account => call('teacher','reviewPaper',{account});
const save = (answers,revision) => call('teacher','saveSchoolAnswers',{account:'ann',answers,revision});
assert.equal(get('').questions[0].answer,0);
assert.equal(get('ann').online,null);
assert.equal(save({a:2}).ok,false);
assert.equal(save({unknown:1}).ok,false);
const initial = save({a:0,b:1,c:''});
assert(initial.ok,initial.error);
assert.deepEqual(get('ann').school.answers,{a:0,b:1});
assert.deepEqual(initial.school.results.map(r=>r.correct),[true,false,false]);
assert.equal(initial.school.correctCount,1);
assert.equal(sheets.作答紀錄.length,0);
assert.equal(save({}).ok,false);
assert.deepEqual(get('ben').school.answers,{});
assert.equal(save({},initial.revision).school.correctCount,0);
assert.deepEqual(get('ann').school.answers,{});
assert.equal(sheets.學校答案.length,1);
assert.equal(call('ann','submit',{mode:'paper',answers:{a:1}}).score,0);
const redo = call('ann','submit',{mode:'paper',answers:{a:0,b:0}});
assert.equal(redo.score,4);
assert.equal(call('ann','getSubmission',{id:redo.submissionId}).submission.score,4);
assert.equal(get('ann').online.correctCount,2);
assert.equal(get('ann').school.correctCount,0);
assert.equal(get('ben').online,null);
const el = {};
result.render(el,{...initial,...initial.school},{review:true,number:1,showAnswer:true});
for (const t of ['答對','答錯','未作答','短文','reading.png','question.png','解說','正確答案','yes','no']) {
  assert(el.innerHTML.includes(t),t);
}
assert.doesNotMatch(el.innerHTML,/data-submit|qe-timer/);
const teacher = read('teacher.html').split('<script>')[1].split('</script>')[0];
new vm.Script(teacher);
const context = {};
vm.runInNewContext(teacher.slice(teacher.indexOf('function categoryReport'),teacher.indexOf('function viewStudents')),context);
assert.match(context.categoryReport([{exam:'會考',papers}]),/未發現異常分類/);
assert.match(read('index.html'),/PAPER_GROUPS = .*學校考卷/);

function tab(rows) {
  return {
    rows, getLastColumn:()=>rows[0].length, getMaxColumns:()=>50, setFrozenRows(){},
    getRange(row,col) {
      return {
        getValues:()=>[rows[0].slice()],
        setValues([values]) { rows[row-1].splice(col-1,values.length,...values); return this; },
        setFontWeight(){}, setNumberFormat(){}
      };
    }
  };
}
const tabs = {卷子:tab([['id','自訂欄'],['p0','保留']])};
const ctx = vm.createContext({Logger:{log(){}}});
vm.runInContext(read('Code.gs'),ctx);
ctx.getSpreadsheet = () => ({
  getSheetByName:name=>tabs[name], insertSheet:name=>tabs[name]=tab([[]])
});
ctx.setupSheets();
assert.deepEqual(tabs.學校答案.rows[0],['id','paperId','account','answers','revision']);
assert(tabs.卷子.rows[0].includes('category'));
assert.deepEqual(tabs.卷子.rows[1],['p0','保留']);
const before = JSON.stringify(tabs);
ctx.setupSheets();
assert.equal(JSON.stringify(tabs),before);
console.log('School review PASS');

// Exercise the actual teacher handlers with an in-memory DOM and the real API.
async function teacherFlow() {
  function node() {
    const children = {};
    return {
      isConnected:true, options:[], selectedIndex:0, children:[],
      add(option) { this.options.push(option); },
      get length() { return this.options.length; },
      get value() { return this.options[this.selectedIndex]?.value ?? this.raw ?? ''; },
      set value(v) {
        this.raw = String(v);
        this.selectedIndex = this.options.findIndex(o => String(o.value) === String(v));
      },
      querySelector(key) { return children[key] ||= node(); },
      querySelectorAll() { return []; },
      addEventListener(type, fn) { this['on' + type] = fn; },
      appendChild(child) { this.children.push(child); },
      set innerHTML(html) { this.html = html; for (const key in children) delete children[key]; }
    };
  }
  const nodes = {};
  const element = key => nodes[key] ||= node();
  element('student').add({value:''});
  element('source').add({value:'school'});
  element('source').add({value:'online'});
  const requests = [];
  const scope = {
    app:node(), head:()=>'', bindHead(){}, V, QuizResult:result,
    Option:function(text,value) { this.text = text; this.value = value; },
    document:{getElementById:element,createElement:node},
    API:{call:async (action,params)=>{
      requests.push(action);
      const data = call('teacher',action,params);
      assert(data.ok,data.error);
      return data;
    }},
    showError(el,e) { throw e; }
  };
  const tick = () => new Promise(resolve=>setImmediate(resolve));
  vm.runInNewContext(teacher.slice(teacher.indexOf('function viewReview()'),teacher.indexOf('function render()'))+'\nviewReview();',scope);
  await tick();
  const body = element('reviewBody');
  assert.match(body.html,/正確答案/);
  element('student').value = 'ann';
  element('student').onchange();
  await tick();
  const input = body.querySelector('.school-editor').children[0].children[0];
  input.value = '0';
  input.oninput();
  element('steps').querySelector('#next').onclick();
  assert.match(body.html,/題目b/);
  element('saveSchool').onclick();
  await tick();
  assert.match(element('feedback').textContent,/1 \/ 3/);
  element('source').selectedIndex = 1;
  element('source').onchange();
  assert.match(element('feedback').textContent,/2 \/ 3/);
  assert.equal(element('saveSchool').disabled,true);
  assert(!requests.includes('submit'));
  // 從學生摺疊區點卷子：學生選單一起切到那位學生，並重新載入
  assert.match(element('paperPicker').html, /共用卷子/);
  element('student').value = '';
  const before = requests.length;
  const pick = {disabled:false, closest(){ return this; }, hasAttribute:()=>false,
    getAttribute:k => ({'data-paper':'p0','data-account':'ann'})[k]};
  element('paperPicker').onclick({target:pick});
  await tick();
  assert.equal(element('student').value, 'ann');
  assert.equal(element('paper').value, 'p0');
  assert.equal(requests.length, before + 1);
  assert.equal(requests[requests.length - 1], 'reviewPaper');
}
teacherFlow().then(()=>console.log('Teacher flow PASS')).catch(error=>{
  console.error(error);
  process.exitCode = 1;
});
