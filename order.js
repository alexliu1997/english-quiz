'use strict';

// 句子重組題（type: 'order'）的作答區，exam.js 會用到。
// 題目：options 是打散的字塊，answer 是正確順序的索引（例如 [2,0,3,1]）；學生的答案也是索引陣列。
// 拖拉用 dnd-kit（dnd-kit.js，壓縮後約 36 KB，頁面上有這種題目才下載）。
// 還沒下載完或下載失敗時，先點一塊、再點它要去的位置也能排。
var QuizOrder = (function () {
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // 0 到 count-1 每個剛好出現一次才算排完
  function valid(value, count) {
    return Array.isArray(value) && count > 0 && value.length === count &&
      value.slice().sort(function (a, b) { return a - b; })
        .every(function (v, i) { return v === i; });
  }

  function orderOf(q, value) {
    var n = (q.options || []).length;
    return valid(value, n) ? value.slice() : (q.options || []).map(function (_, i) { return i; });
  }

  // 把第 from 塊移到第 to 個位置，其他往旁邊讓
  function moved(list, from, to) {
    var out = list.slice();
    out.splice(to, 0, out.splice(from, 1)[0]);
    return out;
  }

  // 拿著第 from 塊、指標在 (x, y) 時，該放到第幾個位置；-1 是不用動。
  // boxes 是每一塊目前的位置（照順序）。以「有沒有過那塊的中線」判斷，字塊長短差很多時才不會來回跳。
  function landing(boxes, from, x, y) {
    var row = [], hit = -1;
    boxes.forEach(function (b, i) { if (y >= b.top - 6 && y <= b.top + b.height + 6) row.push(i); });
    if (!row.length) return -1;
    function mid(i) { return boxes[i].left + boxes[i].width / 2; }
    var first = row[0], last = row[row.length - 1];
    if (first <= from) {          // 往前：第一塊中線在指標右邊的
      hit = row.filter(function (i) { return i < from && x < mid(i); })[0];
      if (hit === undefined) hit = last < from ? last + 1 : -1;
    }
    if (last >= from && (hit < 0 || hit === undefined)) {   // 往後：最後一塊已經被指標越過的
      hit = row.filter(function (i) { return i > from && x > mid(i); }).pop();
      if (hit === undefined) hit = first > from ? first - 1 : -1;
    }
    return hit === from ? -1 : hit;
  }

  function html(q, value, disabled) {
    return '<div class="qo" data-order><p class="qo-hint" id="qo-hint">拖動字塊，排成正確的句子。也可以先點一塊，再點它要去的位置。</p>' +
      '<div class="qo-line" role="group" aria-label="句子的字塊" aria-describedby="qo-hint">' +
      orderOf(q, value).map(function (k) {
        return '<button type="button" class="qo-chip" aria-roledescription="字塊" data-k="' + k + '"' + (disabled ? ' disabled' : '') + '>' +
          esc(q.options[k]) + '</button>';
      }).join('') + '</div></div>';
  }

  var loading = null;
  function load() {
    if (window.QuizDnd) return Promise.resolve(window.QuizDnd);
    if (!loading) {
      loading = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = 'dnd-kit.js?v=0.5.4';
        s.onload = function () { resolve(window.QuizDnd); };
        s.onerror = function () { loading = null; s.remove(); reject(new Error('dnd-kit 沒有載入')); };
        document.head.appendChild(s);
      });
    }
    return loading;
  }

  // 綁定作答；onChange(索引陣列) 在每次放下字塊時呼叫。回傳清理函式，重畫或離開前要先呼叫。
  function bind(root, q, value, onChange) {
    var line = root.querySelector('.qo-line');
    var order = orderOf(q, value);
    var Dnd = null, manager = null, items = [], picked = null, dragging = false, closed = false;

    function say(text) {
      var U = window.QuizUI;
      if (U && U.announce) U.announce(text);
    }
    function calm() { return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    function chips() { return Array.prototype.slice.call(line.querySelectorAll('.qo-chip')); }
    function chipOf(k) { return line.querySelector('.qo-chip[data-k="' + k + '"]'); }
    function pick(k) {
      picked = k;
      chips().forEach(function (chip) {
        var on = Number(chip.getAttribute('data-k')) === k;
        chip.classList.toggle('picked', on);
        chip.setAttribute('aria-pressed', String(on));
      });
    }

    // dnd-kit 每移動一下就問每一塊「是不是放在你這裡」；鍵盤移動用套件原本的判斷
    function detect(input) {
      var op = input.dragOperation, source = op.source;
      if (!source || !op.activatorEvent || op.activatorEvent.type.indexOf('key') === 0) return Dnd.defaultCollisionDetection(input);
      var list = items.slice().sort(function (a, b) { return a.index - b.index; }), from = -1, me = -1;
      var slot = line.querySelector('[data-dnd-placeholder]');
      var boxes = list.map(function (item, i) {
        if (item.id === source.id) from = i;
        if (item.id === input.droppable.id) me = i;
        var node = item.id === source.id && slot ? slot : item.element;
        return { left: node.offsetLeft, top: node.offsetTop, width: node.offsetWidth, height: node.offsetHeight };
      });
      var at = line.getBoundingClientRect(), p = op.position.current;
      if (from < 0 || landing(boxes, from, p.x - at.left - line.clientLeft, p.y - at.top - line.clientTop) !== me || me < 0) return null;
      return { id: input.droppable.id, value: 1, type: 2, priority: 3 };
    }

    function stop() {
      items.forEach(function (item) { item.destroy(); });
      items = [];
      if (manager) manager.destroy();
      manager = null;
    }
    function start() {
      if (!Dnd || closed) return;
      stop();
      manager = new Dnd.DragDropManager({
        sensors: function () {
          return [Dnd.PointerSensor.configure({
            activationConstraints: [new Dnd.PointerActivationConstraints.Distance({ value: 4 })]
          }), Dnd.KeyboardSensor];
        },
        plugins: function (defaults) {
          function text(event) {
            var s = event.operation.source;
            return s ? '「' + q.options[Number(String(s.id).slice(1))] + '」' : '';
          }
          return defaults.filter(function (p) { return p !== Dnd.Accessibility; }).concat(Dnd.Accessibility.configure({
            screenReaderInstructions: { draggable: '按空白鍵拿起字塊，用方向鍵移動，再按空白鍵放下，按 Esc 取消。' },
            announcements: {
              dragstart: function (event) { return '拿起' + text(event); },
              dragend: function (event) {
                return event.canceled ? '取消移動' : text(event) + '放好了，現在是：' + sentence(read());
              }
            }
          }));
        }
      });
      manager.monitor.addEventListener('dragstart', function () { dragging = true; pick(null); });
      manager.monitor.addEventListener('dragend', function (event) {
        // 等套件把位置收好，再讀最後的順序
        setTimeout(function () {
          dragging = false;
          if (closed || event.canceled) return;
          order = read();
          onChange(order.slice());
        }, 0);
      });
      items = chips().map(function (chip, i) {
        return new Dnd.Sortable({
          id: 'w' + chip.getAttribute('data-k'), index: i, group: 'sentence', element: chip, collisionDetector: detect,
          transition: { duration: calm() ? 0 : 240, easing: 'cubic-bezier(.2,.8,.2,1)' }
        }, manager);
      });
    }
    function read() {
      return items.slice().sort(function (a, b) { return a.index - b.index; })
        .map(function (item) { return Number(String(item.id).slice(1)); });
    }
    function sentence(list) { return list.map(function (k) { return q.options[k]; }).join(' '); }

    // 用點的方式換位置：照新順序重排，再從舊位置滑過去
    function place(next, focusKey) {
      var before = {};
      chips().forEach(function (chip) { before[chip.getAttribute('data-k')] = chip.getBoundingClientRect(); });
      stop();
      order = next;
      order.forEach(function (k) { line.appendChild(chipOf(k)); });
      if (!calm()) chips().forEach(function (chip) {
        var a = before[chip.getAttribute('data-k')], b = chip.getBoundingClientRect();
        if (chip.animate && (a.left !== b.left || a.top !== b.top)) {
          chip.animate([{ transform: 'translate(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px)' }, { transform: 'none' }],
            { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
        }
      });
      start();
      chipOf(focusKey).focus({ preventScroll: true });
      say('現在是：' + sentence(order));
      onChange(order.slice());
    }
    function onClick(event) {
      var chip = event.target.closest && event.target.closest('.qo-chip');
      if (!chip || dragging) return;
      var k = Number(chip.getAttribute('data-k'));
      if (picked === null) { pick(k); say('選了「' + q.options[k] + '」，再點它要去的位置'); return; }
      var from = picked;
      pick(null);
      if (from !== k) place(moved(order, order.indexOf(from), order.indexOf(k)), from);
    }

    line.addEventListener('click', onClick);
    load().then(function (lib) { Dnd = lib; start(); }, function () { /* 點選的方式照樣能用 */ });
    return function () { closed = true; line.removeEventListener('click', onClick); stop(); };
  }

  return { html: html, bind: bind, load: load, valid: valid, moved: moved, landing: landing };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = QuizOrder;
else if (typeof window !== 'undefined') window.QuizOrder = QuizOrder;
