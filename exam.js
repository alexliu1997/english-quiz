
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
    // 分隔線位置（%，限 25–75）左右、上下各記一個；字級三段。都存在這台裝置。
    var view = { cols: 50, rows: 46, font: 0 };
    try {
      var savedView = JSON.parse(localStorage.getItem('quizExamView') || '{}');
      ['cols', 'rows'].forEach(function (k) {
        if (savedView[k] >= 25 && savedView[k] <= 75) view[k] = savedView[k];
      });
      if ([0, 1, 2].indexOf(savedView.font) >= 0) view.font = savedView.font;
    } catch (e) {}
    function saveView() {
      try { localStorage.setItem('quizExamView', JSON.stringify(view)); } catch (e) {}
    }
    var FONT_NAMES = ['標準', '大', '特大'];
    var move = ''; // 換題方向 next / prev，決定題目從哪邊滑進來
    // 作答狀態只有三種：answering（作答中）→ submitted（已交卷）；
    // 離開作答頁時（卸載）變 closed。交卷確認視窗開著時仍是 answering。
    var phase = 'answering';
    var orderOff = null; // 句子重組題的清理函式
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
      if (q.type === 'order') {
        return Array.isArray(v) && v.length === (q.options || []).length;
      }
      if (q.type === 'match') {
        return Array.isArray(v) && v.length === (q.items || []).length &&
          v.every(function (x) { return x !== null && x !== undefined; });
      }
      return v !== null && v !== undefined;
    }

    function unansweredCount() {
      return questions.filter(function (q) { return !isAnswered(q); }).length;
    }

    function numbersOf(test) {
      return questions.map(function (q, i) { return test(q) ? i : -1; })
        .filter(function (i) { return i >= 0; });
    }
    function ui(name) {
      var U = typeof window !== 'undefined' && window.QuizUI;
      if (U && U[name]) return U[name].apply(U, Array.prototype.slice.call(arguments, 1));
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
        var chips = function (label, list) {
          return list.length ? '<div class="qe-left"><span>' + label + '</span>' + list.map(function (i) {
            return '<button type="button" class="qe-num" data-goto="' + i + '" aria-label="回到第 ' +
              (i + 1) + ' 題">' + (i + 1) + '</button>';
          }).join('') + '</div>' : '';
        };
        promptBox.innerHTML = '<section><p>' + esc(msg) + '</p>' +
          chips('未作答', numbersOf(function (q) { return !isAnswered(q); })) +
          chips('待檢查', numbersOf(function (q) { return marked[q.id]; })) +
          '<button type="button" class="qe-btn" data-cancel autofocus>再檢查一下</button>' +
          '<button type="button" class="qe-btn primary">確定交卷</button></section>';
        promptBox.addEventListener('cancel', function (event) {
          event.preventDefault();
          dismissPrompt();
        });
        promptBox.addEventListener('click', function (event) {
          if (event.target === promptBox) { dismissPrompt(); return; }
          var go = event.target && event.target.getAttribute && event.target.getAttribute('data-goto');
          if (!go) return;
          dismissPrompt();
          goTo(Number(go), '');
        });
        promptBox.querySelector('[data-cancel]').onclick = dismissPrompt;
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

    function imageHtml(src, alt, cls) {
      var V = typeof QuizView !== 'undefined' ? QuizView : null;
      if (V && V.imageHtml) return V.imageHtml(src, alt, cls);
      return '<img' + (cls ? ' class="' + cls + '"' : '') + ' alt="' + esc(alt) + '" src="' + esc(src) +
        '" tabindex="0" role="button" data-zoom="' + esc(src) + '">';
    }
    function optionParts(opt, i) {
      var V = typeof QuizView !== 'undefined' ? QuizView : null;
      return V && V.optionParts ? V.optionParts(opt, i) : { key: String.fromCharCode(65 + i), text: opt };
    }

    function stemHtml(q) {
      var html = '<div class="qe-stem">' + esc(q.stem);
      if (q.image) html += imageHtml(q.image, '題目圖片', '');
      return html + '</div>';
    }

    function answerHtml(q) {
      if (q.type === 'fill') {
        return '<input class="qe-fill" type="text" data-fill placeholder="請輸入答案" aria-label="答案" autocomplete="off" autocapitalize="off" spellcheck="false" value="' +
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
          return '<div class="qe-match-row"><label for="qe-match-' + i + '">' + esc(item) +
            '</label><select id="qe-match-' + i + '" data-match="' + i + '">' + options + '</select></div>';
        }).join('');
      }
      if (q.type === 'order' && typeof QuizOrder !== 'undefined') {
        return QuizOrder.html(q, answers[q.id], phase !== 'answering');
      }
      // single
      return (q.options || []).map(function (opt, i) {
        var part = optionParts(opt, i), on = answers[q.id] === i;
        return '<button type="button" class="qe-opt' + (on ? ' selected' : '') +
          '" aria-pressed="' + on + '" data-single="' + i + '"><span class="qe-key">' + esc(part.key) +
          '</span><span class="qe-opt-text">' + esc(part.text) + '</span></button>';
      }).join('');
    }

    // 題組文章的圖（海報、菜單、圖表等），放在標題下、內文上
    function passageImage(passage) {
      // 點圖在同一頁放大（view-utils.js 的 setupLightbox），手機上可以看清小字
      return passage.image
        ? imageHtml(passage.image, passage.title, 'qe-passage-img') +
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

    function numLabel(item, i) {
      return '第 ' + (i + 1) + ' 題，' + (isAnswered(item) ? '已作答' : '未作答') + (marked[item.id] ? '，待檢查' : '');
    }
    function markText(q) {
      var on = q && marked[q.id];
      return window.innerWidth > 768 ? (on ? '取消待檢查' : '標記待檢查') : (on ? '取消標記' : '標記');
    }
    // 選答案、標記時只更新有變的地方，不整頁重畫：動畫接得起來、焦點不會跑掉、圖片不會閃。
    function refresh() {
      save();
      var q = questions[current];
      el.querySelectorAll('[data-jump]').forEach(function (btn, i) {
        btn.classList.toggle('answered', isAnswered(questions[i]));
        btn.classList.toggle('marked', !!marked[questions[i].id]);
        if (btn.setAttribute) btn.setAttribute('aria-label', numLabel(questions[i], i));
      });
      el.querySelectorAll('[data-single]').forEach(function (btn, i) {
        var on = answers[q.id] === i;
        if (!btn.classList) return;
        btn.classList.toggle('selected', on);
        btn.setAttribute('aria-pressed', String(on));
      });
      var mark = el.querySelector('[data-mark]');
      if (mark && mark.classList) {
        mark.classList.toggle('mark-on', !!marked[q.id]);
        mark.textContent = markText(q);
      }
      var done = questions.length - unansweredCount();
      var bar = el.querySelector('[data-progress]');
      if (bar && bar.style) bar.style.transform = 'scaleX(' + done / questions.length + ')';
      var count = el.querySelector('[data-count]');
      if (count) count.textContent = '已答 ' + done + ' / ' + questions.length;
    }

    function goTo(index, direction) {
      if (index < 0 || index >= questions.length) return;
      move = direction || (index > current ? 'next' : index < current ? 'prev' : '');
      // 記住焦點在哪顆按鈕，重畫後還回去（鍵盤使用者可以連續按下一題）
      var active = typeof document !== 'undefined' && document.activeElement;
      var held = active && active.getAttribute && el.contains && el.contains(active)
        ? ['data-next', 'data-prev', 'data-jump'].filter(function (a) { return active.hasAttribute(a); })[0] : '';
      current = index;
      save(); render();
      move = '';
      if (held) {
        var target = held === 'data-jump' ? el.querySelector('[data-jump="' + current + '"]') : el.querySelector('[' + held + ']');
        if (target && target.disabled) target = el.querySelector(held === 'data-next' ? '[data-prev]' : '[data-next]');
        if (target && target.focus) target.focus({ preventScroll: true });
      }
      ui('announce', '第 ' + (current + 1) + ' 題，共 ' + questions.length + ' 題');
      preloadNext();
      if (window.innerWidth <= 768 && el.scrollIntoView) {
        var stem = el.querySelector('.qe-stem');
        if (!stem) return;
        var rect = stem.getBoundingClientRect();
        if (rect.top < 0 || rect.top + Math.min(60, rect.height) > window.innerHeight) {
          el.scrollIntoView({block:'start'});
        }
      }
    }

    // 先在背景抓下一題的圖，換題時不用等
    function preloadNext() {
      var q = questions[current + 1];
      if (!q || typeof Image === 'undefined') return;
      var passage = q.passageId && passages[q.passageId];
      [q.image, passage && passage.image].forEach(function (src) {
        if (src) new Image().src = (typeof QuizView !== 'undefined' && QuizView.webpOf && QuizView.webpOf(src)) || src;
      });
    }

    function render() {
      if (orderOff) { orderOff(); orderOff = null; }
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
        return '<button type="button" class="' + cls + '" data-jump="' + i + '" aria-label="' + numLabel(item, i) + '"' +
          (i === current ? ' aria-current="step"' : '') + '>' +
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
          ? 'grid-template-rows:' + view.rows + '% 8px minmax(0,1fr)'
          : 'grid-template-columns:' + view.cols + '% 8px minmax(0,1fr)';
        main = '<div class="qe-main' + (vertical ? ' vertical' : '') +
          (passage ? ' qe-reading' : '') +
          '" data-main style="' + style + '">' + left +
          '<div class="qe-divider" data-divider role="separator" tabindex="0" aria-label="調整' +
            (vertical ? '上下' : '左右') + '版面大小" aria-orientation="' + (vertical ? 'horizontal' : 'vertical') +
            '" aria-valuemin="25" aria-valuemax="75" aria-valuenow="' + Math.round(vertical ? view.rows : view.cols) +
            '" title="拖曳調整，點兩下還原"></div>' + right + '</div>';
      } else {
        main = '<div class="qe-main"><div class="qe-pane">' +
          stemHtml(q) + answerHtml(q) + '</div></div>';
      }

      // 長文章自己捲動：重畫前記住捲動位置，同一篇文章／同一題就還原，
      // 避免點選項後文章跳回頂端。
      var oldPassage = el.querySelector('[data-passage]');
      var oldQPane = el.querySelector('[data-qpane]');
      var keepSame = !!(oldPassage && passage &&
        oldPassage.getAttribute('data-passage') === String(passage.id));
      var keepPassage = oldPassage && passage &&
        oldPassage.getAttribute('data-passage') === String(passage.id)
        ? oldPassage.scrollTop : 0;
      var keepQPane = oldQPane && q &&
        oldQPane.getAttribute('data-qpane') === String(q.id)
        ? oldQPane.scrollTop : 0;

      el.innerHTML =
        '<div class="qe" data-font="' + view.font + '" data-move="' + move + '"' +
          (oldPassage && keepSame ? ' data-same-passage' : '') + '>' +
          '<div class="qe-head"><h1>' + esc(opts.title || '作答') + '</h1>' +
            '<span class="qe-count" data-count>已答 ' + (questions.length - unansweredCount()) + ' / ' + questions.length + '</span>' +
            '<button type="button" class="qe-btn qe-font" data-font-btn aria-label="字級：' + FONT_NAMES[view.font] +
              '，點一下切換" title="調整字級">Aa</button>' +
            (remainSec !== null
              ? '<div class="qe-timer' + (remainSec <= 60 ? ' low' : '') +
                '" data-timer>' + fmtTime(remainSec) + '</div>'
              : '') +
          '</div>' +
          '<div class="qe-progress" aria-hidden="true"><i data-progress style="transform:scaleX(' +
            (questions.length ? (questions.length - unansweredCount()) / questions.length : 0) + ')"></i></div>' +
          (wide ? '' : '<details class="qe-picker"><summary>第 ' + (current + 1) +
            ' / ' + questions.length + ' 題　選擇題號</summary>') +
          '<div class="qe-nums">' + nums + '</div>' +
          (wide ? '' : '</details>') +
          main +
          '<div class="qe-foot">' +
            '<button type="button" class="qe-btn ' + (phase === 'answering' && current < questions.length - 1 ? 'later' : 'primary') + '" data-submit' +
              (phase !== 'answering' ? ' disabled' : '') + '>' +
              (phase !== 'answering' ? '已交卷' : '交卷') + '</button>' +
            '<span class="qe-nav">' +
            '<button type="button" class="qe-btn' +
              (q && marked[q.id] ? ' mark-on' : '') + '" data-mark>' +
              markText(q) + '</button>' +
            '<button type="button" class="qe-btn" data-prev' +
              (current === 0 ? ' disabled' : '') + '>上一題</button>' +
            '<button type="button" class="qe-btn' + (current < questions.length - 1 ? ' next' : '') + '" data-next' +
              (current >= questions.length - 1 ? ' disabled' : '') + '>下一題</button>' +
            '</span>' +
          '</div>' +
          (wide ? '<p class="qe-keys">鍵盤：<kbd>A</kbd>–<kbd>D</kbd> 選答案　<kbd>←</kbd> <kbd>→</kbd> 換題　<kbd>M</kbd> 標記</p>' : '') +
        '</div>';

      var newPassage = el.querySelector('[data-passage]');
      if (newPassage && keepPassage) newPassage.scrollTop = keepPassage;
      var newQPane = el.querySelector('[data-qpane]');
      if (newQPane && keepQPane) newQPane.scrollTop = keepQPane;

      bind(q, vertical);
    }

    function bind(q, vertical) {
      el.querySelectorAll('[data-jump]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          goTo(Number(btn.getAttribute('data-jump')), '');
        });
      });
      var prev = el.querySelector('[data-prev]');
var next = el.querySelector('[data-next]');
      var mark = el.querySelector('[data-mark]');
      var submitBtn = el.querySelector('[data-submit]');
      if (prev) prev.addEventListener('click', function () {
        goTo(current - 1, 'prev');
      });
      if (next) next.addEventListener('click', function () {
        goTo(current + 1, 'next');
      });
      if (mark && q) mark.addEventListener('click', function () {
        toggleMark();
      });
      var font = el.querySelector('[data-font-btn]');
      if (font) font.addEventListener('click', function () {
        view.font = (view.font + 1) % 3;
        saveView();
        el.querySelector('.qe').setAttribute('data-font', view.font);
        font.setAttribute('aria-label', '字級：' + FONT_NAMES[view.font] + '，點一下切換');
        ui('announce', '字級' + FONT_NAMES[view.font]);
      });
      if (submitBtn) submitBtn.addEventListener('click', function () { submit(false); });
      if (!q || phase !== 'answering') return;

      el.querySelectorAll('[data-single]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          answers[q.id] = Number(btn.getAttribute('data-single'));
          refresh();
        });
      });
      var fill = el.querySelector('[data-fill]');
      if (fill) fill.addEventListener('input', function () {
        answers[q.id] = fill.value;
        refresh();
      });
      el.querySelectorAll('[data-match]').forEach(function (sel) {
        sel.addEventListener('change', function () {
          var given = Array.isArray(answers[q.id])
            ? answers[q.id].slice()
            : (q.items || []).map(function () { return null; });
          var i = Number(sel.getAttribute('data-match'));
          given[i] = sel.value === '' ? null : Number(sel.value);
          answers[q.id] = given;
          refresh();
        });
      });

      var orderBox = q.type === 'order' && el.querySelector('[data-order]');
      if (orderBox) orderOff = QuizOrder.bind(orderBox, q, answers[q.id], function (order) {
        answers[q.id] = order;
        refresh();
      });

      var divider = el.querySelector('[data-divider]');
      var main = el.querySelector('[data-main]');
      function setSplit(pct) {
        pct = Math.min(75, Math.max(25, pct));
        view[vertical ? 'rows' : 'cols'] = pct;
        main.style[vertical ? 'gridTemplateRows' : 'gridTemplateColumns'] = pct + '% 8px minmax(0,1fr)';
        divider.setAttribute('aria-valuenow', Math.round(pct));
      }
      if (divider && main) {
        divider.addEventListener('pointerdown', function (ev) {
          ev.preventDefault();
          divider.setPointerCapture(ev.pointerId);
          main.classList.add('dragging');
          function drag(e) {
            var rect = main.getBoundingClientRect();
            var pct = vertical
              ? (e.clientY - rect.top) / rect.height * 100
              : (e.clientX - rect.left) / rect.width * 100;
            setSplit(pct);
          }
          function up() {
            main.classList.remove('dragging');
            divider.removeEventListener('pointermove', drag);
            divider.removeEventListener('pointerup', up);
            divider.removeEventListener('pointercancel', up);
            saveView();
          }
          divider.addEventListener('pointermove', drag);
          divider.addEventListener('pointerup', up);
          divider.addEventListener('pointercancel', up);
        });
        divider.addEventListener('dblclick', function () { setSplit(vertical ? 46 : 50); saveView(); });
        divider.addEventListener('keydown', function (e) {
          var step = { ArrowLeft: -4, ArrowUp: -4, ArrowRight: 4, ArrowDown: 4 }[e.key];
          if (!step) return;
          e.preventDefault();
          e.stopPropagation();
          setSplit((vertical ? view.rows : view.cols) + step);
          saveView();
        });
      }
    }

    function toggleMark() {
      var q = questions[current];
      if (!q || phase !== 'answering') return;
      marked[q.id] = !marked[q.id];
      refresh();
    }

    // 鍵盤作答：A–D（或 1–9）選答案、← → 換題、M 標記。打字中、有視窗開著時不攔。
    function onKey(e) {
      if (phase !== 'answering' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.target && e.target.closest && e.target.closest('input, select, textarea')) return;
      var q = questions[current];
      if (e.key === 'ArrowRight') { e.preventDefault(); goTo(current + 1, 'next'); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(current - 1, 'prev'); return; }
      if (!q || String(e.key).length !== 1) return;
      var key = e.key.toUpperCase();
      if (q.type === 'single') {
        var hit = -1;
        (q.options || []).forEach(function (opt, i) {
          if (hit < 0 && (optionParts(opt, i).key === key || String(i + 1) === key)) hit = i;
        });
        if (hit >= 0) { e.preventDefault(); answers[q.id] = hit; refresh(); return; }
      }
      if (key === 'M') { e.preventDefault(); toggleMark(); }
    }
    window.addEventListener('keydown', onKey);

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
      var beforeSec = remainSec;
      remainSec = Math.max(0, remainSec - steps);
      [[300, '剩下 5 分鐘'], [60, '剩下 1 分鐘']].forEach(function (mark) {
        if (beforeSec > mark[0] && remainSec <= mark[0] && remainSec > 0) ui('toast', mark[1], 'warn');
      });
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

    // 有句子重組題才先下載拖拉用的檔案，學生做到那題時不用等
    if (typeof QuizOrder !== 'undefined' && questions.some(function (q) { return q.type === 'order'; })) {
      QuizOrder.load().catch(function () {});
    }
    save();
    render();
    preloadNext();
    function cleanup() {
      window.removeEventListener('beforeunload', onBeforeUnload);
      dismissPrompt();
      if (orderOff) { orderOff(); orderOff = null; }
      if (phase === 'answering') phase = 'closed';
      if (typeof document !== 'undefined' && document.__quizLightbox) document.__quizLightbox.close();
      clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener('keydown', onKey);
      stopTimer();
    }
    cleanup.hasUnsavedAnswers = hasUnsavedAnswers;
    return cleanup;
  }

  return { mount: mount };
})();

if (typeof window !== 'undefined') window.QuizExam = QuizExam;
