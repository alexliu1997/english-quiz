'use strict';

// 介面效果：深色模式、換頁動畫、提示訊息、確認視窗、骨架載入、圖片載入、結算動畫。
// 只負責「好不好用、好不好看」，不碰作答資料；沒載入這支檔案時網站功能照常。
// 使用者的系統設定「減少動態效果」時，所有動畫都會略過。

var QuizUI = (function () {
  var root = document.documentElement;
  var THEME_KEY = 'quizTheme';
  var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  function reduced() { return motionQuery.matches; }
  function read(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function write(key, value) { try { localStorage.setItem(key, value); } catch (e) {} }
  function el(tag, cls, html) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (html) node.innerHTML = html;
    return node;
  }

  // ---------- 深色模式：沒選過就跟系統 ----------
  function theme() {
    var saved = read(THEME_KEY);
    return saved === 'dark' || saved === 'light' ? saved : (darkQuery.matches ? 'dark' : 'light');
  }
  function applyTheme() {
    var now = theme();
    root.setAttribute('data-theme', now);
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', now === 'dark' ? '#101a2a' : '#f6f2ea');
    document.querySelectorAll('[data-theme-toggle]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(now === 'dark'));
    });
  }
  function themeButton() {
    return '<button type="button" class="btn icon-btn" data-theme-toggle aria-label="深色模式" title="切換深色／淺色" aria-pressed="' +
      (theme() === 'dark') + '"><svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<g class="sun"><circle cx="12" cy="12" r="4.4"/><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8"/></g>' +
      '<path class="moon" d="M20 14.2A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.2Z"/></svg></button>';
  }
  function toggleTheme(btn) {
    function swap() { write(THEME_KEY, theme() === 'dark' ? 'light' : 'dark'); applyThemeForced(); }
    var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    function applyThemeForced() {
      applyTheme();
      // localStorage 不能寫（無痕、空間不足）時，至少這一頁要切換成功
      if (root.getAttribute('data-theme') !== next) root.setAttribute('data-theme', next);
    }
    if (reduced() || !document.startViewTransition) { swap(); return; }
    var box = btn.getBoundingClientRect();
    var x = box.left + box.width / 2, y = box.top + box.height / 2;
    var r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add('vt-theme');
    var vt = document.startViewTransition(swap);
    vt.ready.then(function () {
      root.animate({ clipPath: ['circle(0 at ' + x + 'px ' + y + 'px)', 'circle(' + r + 'px at ' + x + 'px ' + y + 'px)'] },
        { duration: 480, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' });
    }).catch(function () {});
    vt.finished.catch(function () {}).then(function () { root.classList.remove('vt-theme'); });
  }

  // ---------- 換頁 ----------
  // paint 會把新畫面整個畫好；支援的瀏覽器用原生轉場，其他直接換。
  function transition(paint) {
    if (reduced() || !document.startViewTransition || document.visibilityState !== 'visible') { paint(); return; }
    var vt = document.startViewTransition(paint);
    vt.ready.catch(function () {});
    vt.finished.catch(function () {});
    vt.updateCallbackDone.catch(function (e) { console.error(e); });
  }
  var firstPage = true;
  // 新頁面畫好後：分頁標題、捲回頂端、把焦點交給標題（讀螢幕軟體才知道換頁了）
  function arrive(siteName) {
    var h1 = document.querySelector('#app h1');
    if (h1) document.title = h1.textContent.trim() + '｜' + siteName;
    if (firstPage) { firstPage = false; return; }
    window.scrollTo(0, 0);
    if (h1 && (!document.activeElement || document.activeElement === document.body)) {
      h1.setAttribute('tabindex', '-1');
      h1.focus({ preventScroll: true });
    }
  }

  // ---------- 提示訊息 ----------
  var toasts, live;
  function announce(text) {
    if (!live) {
      live = el('div', 'sr-only');
      live.setAttribute('role', 'status');
      document.body.appendChild(live);
    }
    live.textContent = '';
    setTimeout(function () { live.textContent = text; }, 40);
  }
  function toast(text, kind) {
    if (!toasts) {
      toasts = el('div', 'toasts no-print');
      document.body.appendChild(toasts);
    }
    while (toasts.children.length > 2) toasts.firstChild.remove();
    var item = el('div', 'toast ' + (kind || 'info'));
    item.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    item.textContent = text;
    toasts.appendChild(item);
    setTimeout(function () {
      item.classList.add('out');
      setTimeout(function () { item.remove(); }, 260);
    }, kind === 'error' ? 6000 : 3200);
  }

  // 站內確認視窗，回傳 Promise<boolean>
  function confirmBox(text, okLabel) {
    return new Promise(function (resolve) {
      var box = el('dialog', 'qe-confirm');
      if (typeof box.showModal !== 'function') { resolve(window.confirm(text)); return; }
      box.setAttribute('aria-label', text);
      box.innerHTML = '<section><p></p><button type="button" class="btn" autofocus>取消</button>' +
        '<button type="button" class="btn primary"></button></section>';
      box.querySelector('p').textContent = text;
      var buttons = box.querySelectorAll('button');
      buttons[1].textContent = okLabel || '確定';
      function done(answer) { box.close(); box.remove(); resolve(answer); }
      buttons[0].onclick = function () { done(false); };
      buttons[1].onclick = function () { done(true); };
      box.addEventListener('cancel', function (e) { e.preventDefault(); done(false); });
      box.addEventListener('click', function (e) { if (e.target === box) done(false); });
      document.body.appendChild(box);
      box.showModal();
    });
  }

  // 等待伺服器時按鈕顯示轉圈並鎖住，避免連按；work 是 Promise
  function busy(btn, work) {
    if (!btn) return work;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    function end() { btn.disabled = false; btn.removeAttribute('aria-busy'); }
    work.then(end, end);
    return work;
  }

  // ---------- 載入中骨架 ----------
  function loading(kind) {
    function line(w) { return '<i class="sk" style="width:' + w + '%"></i>'; }
    var row = '<div class="sk-row">' + line(42) + line(14) + '</div>';
    var shapes = {
      home: '<div class="sk sk-banner"></div><div class="sk-grid"><div class="card">' + line(30) + line(60) + line(40) +
        '</div><div class="card">' + line(30) + line(60) + line(40) + '</div></div>',
      list: '<div class="card">' + row + row + row + row + '</div>',
      result: '<div class="card">' + line(28) + line(70) + line(55) + '</div><div class="card">' + line(20) + line(90) + line(80) + line(85) + '</div>'
    };
    return '<div class="qz-skeleton" role="status"><span class="sr-only">載入中…</span><div aria-hidden="true">' +
      (shapes[kind] || shapes.list) + '</div><p class="muted qz-slow">伺服器回應較慢，請稍候</p></div>';
  }

  // 交卷等待：紙飛機沿虛線飛（呼應首頁插圖）
  function planeHtml() {
    return '<div class="plane-scene" aria-hidden="true"><svg viewBox="0 0 320 110">' +
      '<path class="plane-path" d="M10 88 C70 20 120 20 150 58 S240 96 310 22"/>' +
      '<g class="plane"><path d="M-15 -11 L17 0 L-15 11 L-8 0Z"/><path class="fold" d="M-8 0 L17 0"/></g></svg></div>';
  }

  // ---------- 圖片：載入中底紋、失敗可重試 ----------
  function isExamImage(node) { return node && node.matches && node.matches('img[data-zoom], .qz-lightbox-img'); }
  document.addEventListener('load', function (e) {
    if (isExamImage(e.target)) e.target.classList.add('is-loaded');
  }, true);
  document.addEventListener('error', function (e) {
    var img = e.target;
    if (!isExamImage(img)) return;
    var pic = img.parentNode;
    var source = pic && pic.tagName === 'PICTURE' && pic.querySelector('source');
    if (source) { source.remove(); return; } // WebP 抓不到就改用原本的 PNG
    if (img.classList.contains('qz-lightbox-img') || img.hidden) return;
    img.hidden = true;
    var retry = el('button', 'btn img-retry');
    retry.type = 'button';
    retry.textContent = '圖片載入失敗，點這裡重試';
    retry.onclick = function () {
      retry.remove();
      img.hidden = false;
      var src = img.getAttribute('data-zoom');
      img.src = src + (src.indexOf('?') < 0 ? '?' : '&') + 'retry=' + Date.now();
    };
    img.insertAdjacentElement('afterend', retry);
  }, true);

  // ---------- 結算 ----------
  function countUp(node, ms) {
    var text = node.textContent;
    var target = Number(text);
    if (!isFinite(target) || target <= 0) return;
    var digits = (text.split('.')[1] || '').length;
    var start = null;
    node.textContent = (0).toFixed(digits);
    var finished = false;
    function finish() { finished = true; node.textContent = text; }
    // 分頁切到背景時 requestAnimationFrame 會停，保底一定換回真正的分數
    setTimeout(finish, ms + 300);
    requestAnimationFrame(function step(now) {
      if (finished) return;
      if (start === null) start = now;
      var t = Math.min(1, (now - start) / ms);
      if (t >= 1) { finish(); return; }
      node.textContent = (target * (1 - Math.pow(1 - t, 3))).toFixed(digits);
      requestAnimationFrame(step);
    });
  }
  function confetti(origin) {
    if (reduced() || !origin.animate) return;
    var box = origin.getBoundingClientRect();
    var layer = el('div', 'confetti no-print');
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
    var colors = ['#993832', '#e3a641', '#f7c86e', '#476483', '#c9583f', '#fae3da'];
    var last;
    for (var i = 0; i < 46; i++) {
      var bit = el('i');
      bit.style.cssText = 'left:' + (box.left + box.width / 2) + 'px;top:' + (box.top + box.height / 2) +
        'px;background:' + colors[i % colors.length] + (i % 3 ? '' : ';clip-path:polygon(0 0,100% 50%,0 100%)');
      layer.appendChild(bit);
      var a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 210;
      var x = Math.cos(a) * d, y = Math.sin(a) * d * .7 - 90, spin = Math.random() * 720 - 360;
      last = bit.animate([
        { transform: 'translate(0,0) scale(.3)', opacity: 1 },
        { transform: 'translate(' + x + 'px,' + y + 'px) rotate(' + spin / 2 + 'deg)', opacity: 1, offset: .35, easing: 'cubic-bezier(.4,0,.9,.6)' },
        { transform: 'translate(' + x * 1.25 + 'px,' + (y + 330) + 'px) rotate(' + spin + 'deg)', opacity: 0 }
      ], { duration: 1500 + Math.random() * 900, easing: 'cubic-bezier(.1,.8,.3,1)', fill: 'forwards' });
    }
    setTimeout(function () { last.cancel(); layer.remove(); }, 2600);
  }
  // 批改結果：分數跳動、每題捲到時對錯章蓋上去；剛交卷且八成以上才灑紙片
  function enhanceResult(box, opts) {
    if (reduced()) return;
    var qr = box.querySelector('.qr');
    if (!qr) return;
    if (opts.celebrate) {
      qr.classList.add('fresh');
      var score = qr.querySelector('.qr-num');
      if (score) countUp(score, 1100);
      if (opts.percent >= 80) setTimeout(function () {
        var ring = qr.querySelector('.qr-ring');
        if (ring && ring.isConnected) confetti(ring);
      }, 850);
    }
    if (!('IntersectionObserver' in window)) return;
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('seen');
        seen.unobserve(entry.target);
      });
    }, { threshold: .15 });
    qr.querySelectorAll('.qr-q').forEach(function (q) { seen.observe(q); });
  }

  // 列印前先把圖片都抓完，PDF 才不會缺圖；最多等 8 秒
  function printWhenReady(scope, title) {
    var waits = Array.from(scope.querySelectorAll('img')).map(function (img) {
      img.loading = 'eager';
      return img.decode ? img.decode().catch(function () {}) : null;
    });
    return Promise.race([Promise.all(waits), new Promise(function (r) { setTimeout(r, 8000); })]).then(function () {
      var old = document.title;
      if (title) document.title = title; // 存 PDF 時的預設檔名
      window.addEventListener('afterprint', function () { document.title = old; }, { once: true });
      window.print();
    });
  }

  // ---------- 網路狀態 ----------
  var offline;
  function network() {
    if (!navigator.onLine && !offline) {
      offline = el('div', 'offline-bar no-print');
      offline.setAttribute('role', 'status');
      offline.textContent = '目前沒有網路，作答可以繼續，交卷要等連線恢復。';
      document.body.insertBefore(offline, document.body.firstChild);
    } else if (navigator.onLine && offline) {
      offline.remove();
      offline = null;
      toast('網路恢復了', 'ok');
    }
  }
  window.addEventListener('online', network);
  window.addEventListener('offline', network);

  document.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('[data-theme-toggle]');
    if (btn) toggleTheme(btn);
  });
  darkQuery.addEventListener('change', applyTheme);
  window.addEventListener('storage', function (e) { if (e.key === THEME_KEY) applyTheme(); });
  applyTheme();
  if (!navigator.onLine) document.addEventListener('DOMContentLoaded', network);

  return {
    reduced: reduced, themeButton: themeButton, transition: transition, arrive: arrive,
    toast: toast, announce: announce, confirm: confirmBox, busy: busy, loading: loading,
    planeHtml: planeHtml, enhanceResult: enhanceResult, printWhenReady: printWhenReady
  };
})();
window.QuizUI = QuizUI;
