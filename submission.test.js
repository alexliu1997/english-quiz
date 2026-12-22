'use strict';
// In-memory adapters exercise the real page callbacks without a browser.
const fs = require('fs');
const vm = require('vm');
const assert = require('node:assert/strict');
const read = f => fs.readFileSync(f, 'utf8');
const page = read('index.html').split('<script>')[1].split('</script>')[0];
const tick = () => new Promise(resolve => setImmediate(resolve));

function sheetTest() {
  const headers = ['id', 'account', 'submittedAt'];
  const rows = [headers, ['original', 'student', 42]];
  const sheet = {
    getLastColumn: () => headers.length, getMaxColumns: () => 50,
    getRange: (row, col) => ({
      getValues: () => [headers.slice()],
      setValues: ([values]) => rows[row - 1].splice(col - 1, 0, ...values)
    })
  };
  const ctx = vm.createContext({Logger: {log() {}}});
  vm.runInContext(read('Code.gs'), ctx);
  ctx.getSpreadsheet = () => ({
    getSheetByName: name => ['Sheet1','工作表1'].includes(name) ? null : sheet
  });
  ctx.setupSheets();
  const once = headers.slice();
  ctx.setupSheets();
  assert.deepEqual(headers, once);
  assert.equal(headers.filter(h => h === 'attemptId').length, 1);
  assert.deepEqual(rows[1], ['original','student',42]);
}

async function flow(kind) {
  const values = new Map();
  const store = {
    getItem: key => values.get(key) || null,
    setItem(key, value) {
      if (kind === 'storage') throw Error('quota');
      values.set(key, value);
    },
    removeItem: key => values.delete(key)
  };
  const nodes = {}, events = {}, requests = [];
  function node(id) {
    return nodes[id] ||= {
      querySelectorAll: () => [],
      querySelector: s => s === '[data-submit]' ? node(s) : null,
      addEventListener: (name, fn) => { node(id)[name] = fn; },
      insertAdjacentHTML: (_, text) => { nodes.notice = text; }
    };
  }
  let ok = false;
  const API = {
    init() {}, getToken: () => 'mock',
    call(action, body) {
      assert.equal(action, 'submit');
      requests.push(body.attemptId);
      if (ok) return Promise.resolve({score: 7});
      const code = {auth:'AUTH', validation:'VALIDATION', server:'SERVER'}[kind] || 'NETWORK';
      if (code === 'AUTH') API.onAuthError();
      return Promise.reject(Object.assign(Error('test'), {code}));
    }
  };
  const ctx = vm.createContext({
    document: { getElementById: node, body: {appendChild() {}},
      createElement: () => ({setAttribute() {}, addEventListener() {}, querySelector: node,
        showModal() {}, close() {}, remove() {}}) }, location: {search:'?mock=1', hash:'#take',
      replace(hash) { this.hash = hash; } },
    crypto: require('crypto'), localStorage: store, sessionStorage: store,
    QuizMock: API, QuizView: {esc: String}, QuizResult: {render(el,data){el.score=data.score;}},
    removeEventListener() {}, URLSearchParams, clearTimeout, clearInterval, setInterval,
    addEventListener: (n, fn) => {events[n] = fn;}
  });
  ctx.window = ctx;
  vm.runInContext(read('exam.js'), ctx);
  vm.runInContext(page.slice(0, page.lastIndexOf('render();')), ctx);
  values.set('quizUser', JSON.stringify({account:'A'}));
  values.set('quizPrefs', JSON.stringify({timer:false, resume:kind !== 'reload'}));
  ctx.session = {mode:'paper', paperId:'one', questions:[{id:'q', type:'single',options:['A']}]};
  if (kind === 'fallback') ctx.crypto = require('crypto').webcrypto;
  if (kind === 'fallback') ctx.crypto = {getRandomValues: ctx.crypto.getRandomValues.bind(ctx.crypto)};
  if (kind === 'legacy') ctx.crypto = undefined;
  ctx.render();
  if (kind === 'storage') assert.match(nodes.takeMsg.textContent, /無法在本機備份/);
  const click = node('[data-submit]').click;
  click(); click();
  assert.equal(requests.length, 0);
  node('[data-cancel]').onclick();
  assert.equal(requests.length, 0);
  click();
  node('.primary').onclick();
  click();
  await tick();
  assert.equal(requests.length, 1);
  assert.match(requests[0], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.notEqual(ctx.newAttemptId(), requests[0]);
  if (kind === 'auth') {
    ctx.render();
    assert.match(nodes.app.innerHTML, /登入已過期/);
    assert.doesNotMatch(nodes.app.innerHTML, /網路不穩/);
    events.online();
    assert.equal(requests.length, 1);
    values.set('quizUser', JSON.stringify({account:'A'}));
    ctx.location.hash = '#home';
  } else if (kind === 'validation' || kind === 'server') {
    ctx.pending = null;
    ctx.render();
    events.online();
    assert.equal(requests.length, 1);
    assert.match(nodes.app.innerHTML, kind === 'validation' ? /作答權限/ : /系統暫時/);
    assert.doesNotMatch(nodes.app.innerHTML, /網路不穩/);
  } else assert.match(nodes.app.innerHTML, kind === 'storage' ? /只保留在這個頁面/ : /已保留在本機/);
  if (kind === 'account') {
    values.set('quizUser', JSON.stringify({account:'B'}));
    events.online();
    assert.equal(requests.length, 1);
    return;
  }
  ok = true;
  if (kind === 'reload' || kind === 'auth') {
    ctx.pending = null;
    ctx.render();
  } else {
    const retry = nodes.retrySubmit.onclick;
    retry(); retry(); events.online();
  }
  await tick();
  assert.equal(requests.length, 2);
  assert.ok(requests[0] && requests[0] === requests[1]);
  assert.equal(ctx.location.hash, '#result');
  ctx.render();
  assert.equal(nodes.body.score, 7);
  if (kind === 'storage') assert.match(nodes.notice, /已交卷成功/);
  else {
    ctx.lastResult = null;
    nodes.body.score = null;
    ctx.render();
    assert.equal(nodes.body.score, 7);
    ctx.location.hash = '#take';
    ctx.render();
    assert.equal(ctx.location.hash, '#home');
  }
  assert.equal(requests.length, 2);
}

async function clientErrors() {
  const ctx = vm.createContext({setTimeout, clearTimeout});
  vm.runInContext(read('api-client.js'), ctx);
  ctx.QuizAPI.init('mock');
  let authCount = 0;
  ctx.QuizAPI.onAuthError = () => { authCount++; };
  for (const code of ['NETWORK', 'AUTH', 'VALIDATION', 'SERVER']) {
    ctx.fetch = async () => {
      if (code === 'NETWORK') throw Error('offline');
      const response = {ok:false, error:'test'};
      if (code !== 'SERVER') response.code = code;
      return {text: async () => JSON.stringify(response)};
    };
    await assert.rejects(ctx.QuizAPI.call('submit', {}), err => err.code === code);
  }
  assert.equal(authCount, 1);
}

(async () => {
  await clientErrors();
  sheetTest();
  for (const scenario of ['double','storage','reload','account','auth','validation','server','fallback','legacy']) await flow(scenario);
  console.log('PASS migration, double clicks, storage errors, restoration, account isolation, AUTH, validation, server and UUID fallbacks');
})().catch(e => {console.error(e); process.exitCode=1;});
