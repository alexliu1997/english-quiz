'use strict';

// 前端 API client，接第二批 Apps Script 後端。
// QuizAPI.init(url) 之後 QuizAPI.call(action, params) 回傳 Promise，
// 成功 resolve 後端回應物件（不含 ok），失敗 reject Error(後端 error 訊息)。
// token 存在 localStorage：login 成功寫入、logout 清掉、token 無效/過期
// （後端回 code:'AUTH'）也清掉並觸發 QuizAPI.onAuthError（頁面自行指定）。

var QuizAPI = (function () {
  var TOKEN_KEY = 'quizToken';
  var TIMEOUT_MS = 15000;
  var baseUrl = '';

  function storage() {
    try { return window.localStorage; } catch (e) { return null; }
  }
  function getToken() {
    var s = storage();
    return s ? (s.getItem(TOKEN_KEY) || '') : '';
  }
  function setToken(token) {
    var s = storage();
    if (!s) return;
    if (token) s.setItem(TOKEN_KEY, token);
    else s.removeItem(TOKEN_KEY);
  }

  function init(url) { baseUrl = String(url || ''); }

  function logout() { setToken(''); }

  // 只讀資料的動作斷線時自動再試一次；交卷、註冊、指派等寫入動作不自動重送。
  var READS = ['listExams', 'mySubmissions', 'getSubmission', 'getPaper',
    'listStudents', 'listSubmissions', 'reviewPaper'];
  function call(action, params) {
    return request(action, params).catch(function (e) {
      if (e.code !== 'NETWORK' || e.timedOut || READS.indexOf(action) < 0) throw e;
      return new Promise(function (resolve) { setTimeout(resolve, 700); })
        .then(function () { return request(action, params); });
    });
  }

  function request(action, params) {
    params = params || {};
    if (action === 'logout') { logout(); return Promise.resolve({}); }
    if (!baseUrl) return Promise.reject(new Error('尚未設定後端網址'));
    var body = { action: action };
    Object.keys(params).forEach(function (k) { body[k] = params[k]; });
    if (!body.token) body.token = getToken();

    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller
      ? setTimeout(function () { controller.abort(); }, TIMEOUT_MS) : null;

    // 不設 Content-Type：fetch 對字串 body 預設 text/plain，Apps Script
    // 不會觸發 CORS 預檢（OPTIONS），後端 doPost 直接 JSON.parse 內容。
    return fetch(baseUrl, {
      method: 'POST',
      body: JSON.stringify(body),
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      return res.text().then(function (text) { return { status: res.status, text: text }; });
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      var text = res.text;
      var data;
      try { data = JSON.parse(text); }
      catch (e) { throw new Error('後端回應不是 JSON（HTTP ' + res.status + '）'); }
      if (!data || data.ok !== true) {
        var msg = (data && data.error) || ('後端錯誤（HTTP ' + res.status + '）');
        if (data && data.code === 'AUTH') {
          setToken('');
          if (typeof QuizAPI.onAuthError === 'function') QuizAPI.onAuthError(msg);
        }
        var err = new Error(msg);
        err.code = data && data.code || 'SERVER';
        throw err;
      }
      if (action === 'login' && data.token) setToken(data.token);
      delete data.ok;
      return data;
    }, function (e) {
      if (timer) clearTimeout(timer);
      var connectionError = new Error(e && e.name === 'AbortError'
        ? '連線逾時，請檢查網路後再試' : '連不上後端，請檢查網路或後端網址');
      connectionError.code = 'NETWORK';
      connectionError.timedOut = !!(e && e.name === 'AbortError');
      throw connectionError;
    });
  }

  return {
    init: init, call: call, logout: logout,
    getToken: getToken, onAuthError: null
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = QuizAPI;
} else if (typeof window !== 'undefined') {
  window.QuizAPI = QuizAPI;
}
