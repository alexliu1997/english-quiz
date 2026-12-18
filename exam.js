
'use strict';

// 作答頁元件（自第一批 exam.html 拆出，QuizExam.mount 介面不變，含計時續作修正）。
// 樣式在 exam.css；頁面需先載入 exam.css 再載入本檔。
var QuizExam = (function () {
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function mount(el, opts) {
    opts = opts || {};
    var questions = opts.questions || [];
    var passages = {};
    (opts.passages || []).forEach(function (p) { passages[p.id] = p; });

    var answers = {};
    var marked = {};
    var current = 0;
    var ratio = 50; // split position, percent, clamped to 25-75
    // 作答狀態只有三種：answering（作答中）→ submitted（已交卷）；
    // 離開作答頁時（卸載）變 closed。交卷確認視窗開著時仍是 answering。
    var phase = 'answering';
    var timerId = null;
    var remainSec = null;
    if (opts.timer && opts.timer.enabled) {
      remainSec = Math.max(0, Math.round((opts.timer.minutes || 0) * 60));
    }

    // Restore saved progress.
    if (opts.resumeKey) {
      try {
        var saved = JSON.parse(localStorage.getItem(opts.resumeKey) || 'null');
        if (saved && (!opts.newAttempt || saved.attemptId === opts.attemptId)) {
          if (saved.attemptId) opts.attemptId = saved.attemptId;
          answers = saved.answers || {};
          (saved.marked || []).forEach(function (id) { marked[id] = true; });
          if (Number.isInteger(saved.current) &&
              saved.current >= 0 && saved.current < questions.length) {
            current = saved.current;
          }
          // Resume the countdown from the saved remaining seconds
          // instead of restarting at the full time limit.
          if (remainSec !== null && typeof saved.remainSec === 'number' &&
              isFinite(saved.remainSec) && saved.remainSec >= 0) {
            remainSec = Math.min(remainSec, Math.floor(saved.remainSec));
          }
        }
      } catch (e) { /* corrupted storage: start fresh */ }
    }

    function save() {
      if (!opts.resumeKey || phase !== 'answering') return;
      try {
        localStorage.setItem(opts.resumeKey, JSON.stringify({
          attemptId: opts.attemptId, answers: answers,
          marked: Object.keys(marked).filter(function (id) { return marked[id]; }),
          current: current,
          remainSec: remainSec
        }));
      } catch (e) { if (opts.onBackupError) opts.onBackupError(); }
    }

    function isAnswered(q) {
      if (!Object.prototype.hasOwnProperty.call(answers, q.id)) return false;
      var v = answers[q.id];
      if (q.type === 'fill') return typeof v === 'string' && v.trim() !== '';
      if (q.type === 'match') {
        return Array.isArray(v) && v.length === (q.items || []).length &&
          v.every(function (x) { return x !== null && x !== undefined; });
      }
      return v !== null && v !== undefined;
    }

    function unansweredCount() {
      return questions.filter(function (q) { return !isAnswered(q); }).length;
    }

    var promptBox = null;
    function dismissPrompt() {
      if (!promptBox) return;
      // close() 在部分舊瀏覽器可能拋錯；拋錯時仍要移除視窗，交卷和備援確認才不會卡住。
      try {
        if (typeof promptBox.close === 'function') promptBox.close();
      } catch (e) {}
      promptBox.remove();
      promptBox = null;
    }

    function submit(auto) {
      if (phase !== 'answering') return;
      if (!auto) {
        var n = unansweredCount();
        var msg = n > 0
          ? '還有 ' + n + ' 題未作答，確定要交卷嗎？'
          : '全部題目都已作答，確定要交卷嗎？';
        if (promptBox) return;
        var dialog = document.createElement('dialog');
        if (typeof dialog.showModal !== 'function' || typeof dialog.close !== 'function') {
          if (window.confirm(msg)) submit(true);
          return;
        }
        promptBox = dialog;
        promptBox.className = 'qe-confirm';
        promptBox.setAttribute('aria-label', msg);
        promptBox.innerHTML = '<section><p>' + esc(msg) + '</p>' +
          '<button type="button" class="qe-btn" autofocus>再檢查一下</button>' +
          '<button type="button" class="qe-btn primary">確定交卷</button></section>';
        promptBox.addEventListener('cancel', function (event) {
          event.preventDefault();
          dismissPrompt();
        });
        promptBox.addEventListener('click', function (event) {
          if (event.target === promptBox) dismissPrompt();
        });
        promptBox.querySelector('button').onclick = dismissPrompt;
        promptBox.querySelector('.primary').onclick = function () { submit(true); };
        document.body.appendChild(promptBox);
        try {
          promptBox.showModal();
        } catch (error) {
          dismissPrompt();
          if (window.confirm(msg)) submit(true);
        }
        return;
      }
      dismissPrompt();
      phase = 'submitted';
      if (typeof document !== 'undefined' && document.__quizLightbox) document.__quizLightbox.close();
      stopTimer();
      if (!opts.attemptId && opts.resumeKey) {
        try { localStorage.removeItem(opts.resumeKey); } catch (e) {}
      }
      render();
      if (typeof opts.onSubmit === 'function') opts.onSubmit(answers, opts.attemptId);
    }

    function fmtTime(sec) {
      var m = Math.floor(sec / 60), s = sec % 60;
      return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }

    function stemHtml(q) {
      var html = '<div class="qe-stem">' + esc(q.stem);
      if (q.image) {
        html += '<img alt="題目圖片" src="' + esc(q.image) + '" tabindex="0" role="button" data-zoom="' + esc(q.image) + '">';
      }
      return html + '</div>';
    }

    function answerHtml(q) {
      if (q.type === 'fill') {
        return '<input class="qe-fill" type="text" data-fill placeholder="請輸入答案" value="' +
          esc(answers[q.id] || '') + '">';
      }
      if (q.type === 'match') {
        var given = Array.isArray(answers[q.id]) ? answers[q.id] : [];
        return (q.items || []).map(function (item, i) {
var options = '<option value="">請選擇</option>' +
            (q.options || []).map(function (opt, j) {
              return '<option value="' + j + '"' +
                (given[i] === j ? ' selected' : '') + '>' + esc(opt) + '</option>';
            }).join('');
          return '<div class="qe-match-row"><label>' + esc(item) +
            '</label><select data-match="' + i + '">' + options + '</select></div>';
        }).join('');
      }
      // single
      return (q.options || []).map(function (opt, i) {
        return '<button type="button" class="qe-opt' +
          (answers[q.id] === i ? ' selected' : '') +
          '" data-single="' + i + '">' + esc(opt) + '</button>';
      }).join('');
    }

    // 題組文章的圖（海報、菜單、圖表等），放在標題下、內文上
    function passageImage(passage) {
      // 點圖在同一頁放大（view-utils.js 的 setupLightbox），手機上可以看清小字
      return passage.image
        ? '<img class="qe-passage-img" alt="' + esc(passage.title) + '" src="' +
          esc(passage.image) + '" tabindex="0" role="button" data-zoom="' + esc(passage.image) + '">' +
          '<div class="qe-img-hint">點圖可放大</div>'
        : '';
    }

    // 文章內文＋文末單字註釋（獨立小框）
    function passageBody(text) {
      var V = typeof QuizView !== 'undefined' ? QuizView : null;
      var g = V && V.splitGlossary ? V.splitGlossary(text) : { body: text, notes: [] };
      return '<p>' + esc(g.body) + '</p>' + (g.notes.length
        ? '<aside class="qe-gloss" aria-label="註"><div class="qe-gloss-h">註</div>' +
          g.notes.map(function (n) { return '<div>' + esc(n) + '</div>'; }).join('') +
          '</aside>'
        : '');
    }

    function render() {
      var q = questions[current];
      var passage = q && q.passageId ? passages[q.passageId] : null;
      var wide = window.innerWidth > 768;
      // Desktop: always split (passage/stem left, options right).
      // Mobile: split top/bottom only for passage questions;
      // short questions without a passage are not split.
      var split = !!q && (wide || !!passage);
      var vertical = split && !wide;

      var nums = questions.map(function (item, i) {
        var cls = 'qe-num' + (isAnswered(item) ? ' answered' : '') +
          (marked[item.id] ? ' marked' : '') + (i === current ? ' current' : '');
        return '<button type="button" class="' + cls + '" data-jump="' + i + '">' +
          (i + 1) + '</button>';
      }).join('');

      var main;
      if (!q) {
        main = '<div class="qe-main"><div class="qe-pane">沒有題目。</div></div>';
      } else if (split) {
        var left = passage
          ? '<div class="qe-pane qe-passage" data-passage="' + esc(passage.id) +
            '" tabindex="0" role="region" aria-label="閱讀文章：' +
            esc(passage.title) + '"><h2>' + esc(passage.title) +
            '</h2>' + passageImage(passage) + passageBody(passage.text) + '</div>'
          : '<div class="qe-pane">' + stemHtml(q) + '</div>';
        var right = '<div class="qe-pane" data-qpane="' + esc(q.id) + '">' +
          (passage ? stemHtml(q) : '') + answerHtml(q) + '</div>';
        var style = vertical
          ? 'grid-template-rows:' + ratio + '% 8px 1fr'
          : 'grid-template-columns:' + ratio + '% 8px 1fr';
        main = '<div class="qe-main' + (vertical ? ' vertical' : '') +
          (passage ? ' qe-reading' : '') +
          '" data-main style="' + style + '">' + left +
          '<div class="qe-divider" data-divider></div>' + right + '</div>';
      } else {
        main = '<div class="qe-main"><div class="qe-pane">' +
          stemHtml(q) + answerHtml(q) + '</div></div>';
      }

      // 長文章自己捲動：重畫前記住捲動位置，同一篇文章／同一題就還原，
      // 避免點選項後文章跳回頂端。
      var oldPassage = el.querySelector('[data-passage]');
      var oldQPane = el.querySelector('[data-qpane]');
      var keepPassage = oldPassage && passage &&
        oldPassage.getAttribute('data-passage') === String(passage.id)
        ? oldPassage.scrollTop : 0;
      var keepQPane = oldQPane && q &&
        oldQPane.getAttribute('data-qpane') === String(q.id)
        ? oldQPane.scrollTop : 0;

      el.innerHTML =
        '<div class="qe">' +
          '<div class="qe-head"><h1>' + esc(opts.title || '作答') + '</h1>' +
            (remainSec !== null
              ? '<div class="qe-timer' + (remainSec <= 60 ? ' low' : '') +
                '" data-timer>' + fmtTime(remainSec) + '</div>'
              : '') +
          '</div>' +
          (wide ? '' : '<details class="qe-picker"><summary>第 ' + (current + 1) +
            ' / ' + questions.length + ' 題　選擇題號</summary>') +
          '<div class="qe-nums">' + nums + '</div>' +
          (wide ? '' : '</details>') +
          main +
          '<div class="qe-foot">' +
            '<button type="button" class="qe-btn primary" data-submit' +
              (phase !== 'answering' ? ' disabled' : '') + '>' +
              (phase !== 'answering' ? '已交卷' : '交卷') + '</button>' +
            '<span class="qe-nav">' +
            '<button type="button" class="qe-btn' +
              (q && marked[q.id] ? ' mark-on' : '') + '" data-mark>' +
              (wide ? (q && marked[q.id] ? '取消待檢查' : '標記待檢查') :
                (q && marked[q.id] ? '取消標記' : '標記')) + '</button>' +
            '<button type="button" class="qe-btn" data-prev' +
              (current === 0 ? ' disabled' : '') + '>上一題</button>' +
            '<button type="button" class="qe-btn" data-next' +
              (current >= questions.length - 1 ? ' disabled' : '') + '>下一題</button>' +
            '</span>' +
          '</div>' +
        '</div>';

      var newPassage = el.querySelector('[data-passage]');
      if (newPassage && keepPassage) newPassage.scrollTop = keepPassage;
      var newQPane = el.querySelector('[data-qpane]');
      if (newQPane && keepQPane) newQPane.scrollTop = keepQPane;

      bind(q, vertical);
    }

    function bind(q, vertical) {
      function showQuestion() {
        save(); render();
        if (window.innerWidth <= 768 && el.scrollIntoView) {
          var stem = el.querySelector('.qe-stem');
          if (!stem) return;
          var rect = stem.getBoundingClientRect();
          if (rect.top < 0 || rect.top + Math.min(60, rect.height) > window.innerHeight) {
            el.scrollIntoView({block:'start'});
          }
        }
      }
      el.querySelectorAll('[data-jump]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          current = Number(btn.getAttribute('data-jump'));
          showQuestion();
        });
      });
      var prev = el.querySelector('[data-prev]');
var next = el.querySelector('[data-next]');
      var mark = el.querySelector('[data-mark]');
      var submitBtn = el.querySelector('[data-submit]');
      if (prev) prev.addEventListener('click', function () {
        if (current > 0) { current--; showQuestion(); }
      });
      if (next) next.addEventListener('click', function () {
        if (current < questions.length - 1) { current++; showQuestion(); }
      });
      if (mark && q) mark.addEventListener('click', function () {
        marked[q.id] = !marked[q.id];
        save(); render();
      });
      if (submitBtn) submitBtn.addEventListener('click', function () { submit(false); });
      if (!q || phase !== 'answering') return;

      el.querySelectorAll('[data-single]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          answers[q.id] = Number(btn.getAttribute('data-single'));
          save(); render();
        });
      });
      var fill = el.querySelector('[data-fill]');
      if (fill) fill.addEventListener('input', function () {
        answers[q.id] = fill.value;
        save();
        // Refresh number bar without losing input focus.
        el.querySelectorAll('[data-jump]').forEach(function (btn, i) {
          btn.classList.toggle('answered', isAnswered(questions[i]));
        });
      });
      el.querySelectorAll('[data-match]').forEach(function (sel) {
        sel.addEventListener('change', function () {
          var given = Array.isArray(answers[q.id])
            ? answers[q.id].slice()
            : (q.items || []).map(function () { return null; });
          var i = Number(sel.getAttribute('data-match'));
          given[i] = sel.value === '' ? null : Number(sel.value);
          answers[q.id] = given;
          save(); render();
        });
      });

      var divider = el.querySelector('[data-divider]');
      var main = el.querySelector('[data-main]');
      if (divider && main) {
        divider.addEventListener('pointerdown', function (ev) {
          ev.preventDefault();
          divider.setPointerCapture(ev.pointerId);
          function move(e) {
            var rect = main.getBoundingClientRect();
            var pct = vertical
              ? (e.clientY - rect.top) / rect.height * 100
              : (e.clientX - rect.left) / rect.width * 100;
            ratio = Math.min(75, Math.max(25, pct));
            if (vertical) main.style.gridTemplateRows = ratio + '% 8px 1fr';
            else main.style.gridTemplateColumns = ratio + '% 8px 1fr';
          }
          function up() {
            divider.removeEventListener('pointermove', move);
            divider.removeEventListener('pointerup', up);
          }
          divider.addEventListener('pointermove', move);
          divider.addEventListener('pointerup', up);
        });
      }
    }

    // 版面只分寬（>768）和窄兩種；只有跨過這條線才重畫。
    // 手機叫出鍵盤、捲動時網址列收合也會觸發 resize，重畫會讓填空框失去焦點、鍵盤被收起。
    var resizeTimer = null;
    var lastWide = window.innerWidth > 768;
    function onResize() {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        var wide = window.innerWidth > 768;
        if (wide === lastWide) return;
        lastWide = wide;
        render();
      }, 150);
    }
    window.addEventListener('resize', onResize);

    // 倒數用實際經過的時間算：手機切到背景或分頁被瀏覽器降速時，
    // 計時器可能好幾十秒才跑一次，只減 1 秒會讓學生多出作答時間。
    var lastTick = Date.now();
    var owedMs = 0;
    function tick(catchUp) {
      if (phase !== 'answering' || remainSec === null) return;
      var now = Date.now();
      owedMs += Math.max(0, now - lastTick);
      lastTick = now;
      // 平常每次至少走 1 秒；從背景回來的補算只走實際經過的整秒數。
      var steps = Math.floor(owedMs / 1000);
      if (!catchUp) steps = Math.max(1, steps);
      if (steps <= 0) return;
      owedMs = Math.max(-1000, owedMs - steps * 1000);
      remainSec = Math.max(0, remainSec - steps);
      var t = el.querySelector('[data-timer]');
      if (t) {
        t.textContent = fmtTime(remainSec);
        t.classList.toggle('low', remainSec <= 60);
      }
      if (remainSec <= 0) submit(true); // time up: auto-submit, no confirm
      else save(); // persist remaining seconds so a reload resumes, not restarts
    }
    function onVisible() {
      // 從背景回來先補算一次，時間到了就馬上交卷。
      if (typeof document !== 'undefined' && document.visibilityState === 'visible' &&
          phase === 'answering' && remainSec !== null) {
        tick(true);
      }
    }
    function stopTimer() {
      if (timerId) clearInterval(timerId);
      timerId = null;
      if (typeof document !== 'undefined' && document.removeEventListener) {
        document.removeEventListener('visibilitychange', onVisible);
      }
    }
    if (remainSec !== null) {
      timerId = setInterval(function () { tick(false); }, 1000);
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', onVisible);
      }
    }

    // 沒開續做時，關掉或重新整理分頁會失去這次作答，先讓瀏覽器問一次。
    function hasUnsavedAnswers() {
      return phase === 'answering' && !opts.resumeKey && questions.some(isAnswered);
    }
    function onBeforeUnload(event) {
      if (!hasUnsavedAnswers()) return;
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);

    save();
    render();
    function cleanup() {
      window.removeEventListener('beforeunload', onBeforeUnload);
      dismissPrompt();
      if (phase === 'answering') phase = 'closed';
      if (typeof document !== 'undefined' && document.__quizLightbox) document.__quizLightbox.close();
      clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      stopTimer();
    }
    cleanup.hasUnsavedAnswers = hasUnsavedAnswers;
    return cleanup;
  }

  return { mount: mount };
})();

if (typeof window !== 'undefined') window.QuizExam = QuizExam;
