'use strict';
// 預覽頁外框：切換風格、切換畫面、總覽。網站本身的程式沒有改。
(function () {
  var STYLES = [
    { id: 'now', name: '現在', look: '米色底、深藍、磚紅', dots: ['#f6f2ea', '#993832'] },
    { id: 'tuned', name: '小改進', look: '風格不變，只調幾個地方', dots: ['#e6ebf3', '#203451'] },
    { id: 'todoist', name: 'Todoist', look: '暖白底、紅按鈕、淡色塊', dots: ['#ffefe5', '#d23b2a'] },
    { id: 'notion', name: 'Notion', look: '白底、紫按鈕、粉彩卡片', dots: ['#e6e0f5', '#5645d4'] },
    { id: 'basecamp', name: 'Basecamp', look: '淡彩紙、藍按鈕、螢光筆', dots: ['#ffdc74', '#2170c6'] },
    { id: 'clay', name: 'Clay', look: '奶油底、大色塊、圓體標題', dots: ['#ff84b0', '#141414'] },
    { id: 'ibm', name: 'IBM', look: '方角、藍色、像正式考試', dots: ['#f4f4f4', '#0f62fe'] },
    { id: 'perplexity', name: 'Perplexity', look: '冷白底、墨黑、襯線字', dots: ['#eef1f1', '#0b2833'] }
  ];
  var PAIRS = [
    { view: 'take', name: '作答', notes: ['<b>選到的答案</b>：從紅色改成深藍，不會看起來像答錯。', '<b>下一題</b>：最常按，改成實心按鈕。「交卷」到最後一題才變實心。'] },
    { view: 'result', shot: 'score', name: '批改', notes: ['<b>分數和圖表</b>：改成深藍，考得好的時候不會一片紅。「文法」「字彙」直接寫在圖上，不用再對數字。'] },
    { view: 'home', name: '首頁', notes: ['<b>考試卡</b>：手機上矮了四成，少滑很多就看得到全部考試。'] },
    { view: 'exam', name: '選卷', notes: ['<b>做過的考卷</b>：按鈕改成外框，還沒做的一眼就找得到。'] }
  ];
  var VIEWS = [['login', '登入'], ['home', '首頁'], ['exam', '選卷'], ['take', '作答'], ['result', '批改']];
  var root = document.documentElement, query = new URLSearchParams(location.search);
  var shot = query.get('shot') === '1';
  var bar = document.querySelector('.pv-bar'), over = document.querySelector('.pv-over');
  var style = 'now', shotView = 'take', lastId = '';
  function $(sel, box) { return (box || document).querySelector(sel); }
  function each(sel, box, fn) { Array.prototype.forEach.call(box.querySelectorAll(sel), fn); }

  function setStyle(id) {
    style = id;
    root.toggleAttribute('data-tuned', id === 'tuned');
    if (id === 'now' || id === 'tuned') root.removeAttribute('data-style'); else root.setAttribute('data-style', id);
    each('.pv-chip', bar, function (chip) {
      var on = chip.dataset.id === id;
      chip.setAttribute('aria-pressed', String(on));
      if (on && id !== 'now') {
        var box = chip.parentNode;
        box.scrollTo({ left: chip.offsetLeft - (box.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' });
      }
    });
  }
  function markView() {
    var h = location.hash, u = user();
    var now = !u ? 'login' : h === '#take' ? 'take' : h.indexOf('#exam/') === 0 ? 'exam' : /^#(result|record\/)/.test(h) ? 'result' : 'home';
    each('.pv-tabs [data-view]', bar, function (b) {
      if (b.dataset.view === now) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  function signIn() {
    if (user() && API.getToken()) return Promise.resolve();
    return API.call('login', { account: 'student01', password: '123456' }).then(function (a) {
      setUser({ account: a.account, name: a.name, role: a.role });
    });
  }
  function openPaper() {
    return API.call('getPaper', { paperId: 'pv-k1' }).then(function (data) {
      var key = resumeKeyFor('paper', data.paper.id);
      if (!readLocal(key)) localStorage.setItem(key, JSON.stringify({ attemptId: newAttemptId(), answers: { v1: 0, v2: 1, v4: 3, v5: 0 },
        marked: ['v3'], current: 1, remainSec: 1084 }));
      session = { title: data.paper.title, exam: data.paper.exam, mode: 'paper', paperId: data.paper.id,
        questions: data.questions, passages: data.passages, minutes: data.paper.timeLimitMin };
    });
  }
  // 去某個畫面；已經在那個畫面就不動，作答到一半也不會重來
  function go(view) {
    document.body.classList.remove('pv-home');
    if (view === 'login') {
      API.logout(); setUser(null); cache = {};
      if (location.hash === '#login') render(); else location.hash = '#login';
      markView();
      return Promise.resolve();
    }
    return signIn().then(function () { return view === 'take' && location.hash !== '#take' ? openPaper() : null; }).then(function () {
      var hash = { home: '#home', exam: '#exam/' + encodeURIComponent('會考'), take: '#take', result: '#record/' + lastId }[view];
      if (location.hash === hash) { if (!$('#app').firstChild || $('.folio')) render(); } else location.hash = hash;
      markView();
    });
  }
  function overview() { document.body.classList.add('pv-home'); window.scrollTo(0, 0); }

  // ---- 切換列 ----
  $('.pv-chips', bar).innerHTML = STYLES.map(function (s) {
    return '<button type="button" class="pv-chip' + (s.id === 'now' ? ' now' : '') + '" data-id="' + s.id + '" aria-pressed="false">' +
      '<i class="pv-dot" style="--a:' + s.dots[0] + ';--b:' + s.dots[1] + '"></i>' + s.name + '</button>';
  }).join('');
  $('.pv-tabs', bar).innerHTML = '<button type="button" class="pv-all">總覽</button>' + VIEWS.map(function (v) {
    return '<button type="button" data-view="' + v[0] + '">' + v[1] + '</button>';
  }).join('');
  bar.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.id) setStyle(b.dataset.id);
    else if (b.dataset.view) go(b.dataset.view);
    else overview();
  });

  // ---- 總覽 ----
  function cards() {
    $('.pv-grid', over).innerHTML = STYLES.filter(function (s) { return s.id !== 'now' && s.id !== 'tuned'; }).map(function (s) {
      return '<button type="button" class="pv-card" data-id="' + s.id + '">' +
        '<img src="shots/' + s.id + '-' + shotView + '.webp" width="390" height="700" loading="lazy" alt="' + s.name + '風格的畫面">' +
        '<strong>' + s.name + '</strong><span>' + s.look + '</span></button>';
    }).join('');
  }
  $('.pv-pairs', over).innerHTML = PAIRS.map(function (p) {
    return '<section class="pv-pair"><div class="pv-why"><h2>' + p.name + '</h2><ul>' + p.notes.map(function (n) { return '<li>' + n + '</li>'; }).join('') + '</ul></div>' +
      ['now', 'tuned'].map(function (id) {
        return '<button type="button" class="pv-card" data-id="' + id + '" data-view="' + p.view + '"><img src="shots/' + id + '-' + (p.shot || p.view) +
          '.webp" width="390" height="700" alt="' + (id === 'now' ? '現在' : '改過') + '的' + p.name + '畫面"><strong>' + (id === 'now' ? '現在' : '小改進') + '</strong></button>';
      }).join('') + '</section>';
  }).join('');
  over.addEventListener('click', function (e) {
    var card = e.target.closest('.pv-card'), seg = e.target.closest('[data-shot]');
    if (card) { setStyle(card.dataset.id); window.scrollTo(0, 0); go(card.dataset.view || shotView); }
    if (seg) {
      shotView = seg.dataset.shot;
      each('[data-shot]', over, function (b) { b.setAttribute('aria-pressed', String(b === seg)); });
      cards();
    }
  });
  cards();

  // ---- 開始：重置假資料、放六次作答紀錄 ----
  window.confirm = function () { return true; }; // 這個頁面跳不出瀏覽器的確認視窗
  window.addEventListener('hashchange', function () { setTimeout(markView, 0); });
  // 放這一頁的 App 可能會自己改深淺色；比較時以頁面裡的太陽／月亮按鈕為準
  var fixes = 0;
  new MutationObserver(function () {
    var want = localStorage.getItem('quizTheme');
    if (want && root.getAttribute('data-theme') !== want && fixes++ < 20) root.setAttribute('data-theme', want);
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  (async function () {
    try {
      QuizMock.reset(); setUser(null);
      Object.keys(localStorage).forEach(function (k) { if (/student01/.test(k)) localStorage.removeItem(k); });
      await signIn();
      for (var i = 0; i < PREVIEW_TRIES.length; i++) {
        var t = PREVIEW_TRIES[i];
        var r = await API.call('submit', { mode: 'paper', paperId: t.paper, attemptId: 'pv' + i, answers: t.answers, at: Date.now() - t.days * 864e5 });
        lastId = r.submissionId;
      }
    } catch (e) { console.error(e); }
    setStyle(query.get('style') || 'now');
    if (query.get('dark') === '1') { localStorage.setItem('quizTheme', 'dark'); root.setAttribute('data-theme', 'dark'); }
    if (shot || query.get('view')) {
      if (shot) root.classList.add('pv-shot');
      await go(query.get('view') || 'take');
      if (query.get('n')) setTimeout(function () { window.scrollTo(0, $('.qr-q[data-n="' + query.get('n') + '"]').getBoundingClientRect().top + window.scrollY - 16); }, 700);
    }
  }());
}());
