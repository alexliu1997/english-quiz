'use strict';

// 結果頁元件：學生結果頁、老師檢討頁、列印頁共用。
// QuizResult.render(el, submission, { printable })
// submission 形狀（submit 回應或 getSubmission 的 submission 皆可）：
//   { score, maxScore, bySkill, results:[{id,earned,max,correct,given,expected,explanation}],
//     questions:[...含 options/items/passageId...], passages:[{id,title,text,image}],
//     exam, name, submittedAt }
// getSubmission 那包分數在 submission.result 裡，這裡自動攤平。
// celebrate:true 時播放結算動畫（剛交卷才給）。
// printable:true 時上方多顯示學生姓名、題組文章直接展開（不收合）。

var QuizResult = (function () {
  var V = (typeof QuizView !== 'undefined') ? QuizView
    : (typeof window !== 'undefined' ? window.QuizView : null);

  function normalize(submission) {
    var s = submission || {};
    var r = s.result || {};
    return {
      score: s.score !== undefined ? s.score : r.score,
      maxScore: s.maxScore !== undefined ? s.maxScore : r.maxScore,
      bySkill: s.bySkill || r.bySkill || {},
      results: s.results || r.results || [],
      questions: s.questions || [],
      passages: s.passages || [],
      answers: s.answers || {},
      exam: s.exam || '',
      name: s.name || '',
      account: s.account || '',
      submittedAt: s.submittedAt
    };
  }

  function badge(result) {
    if (result.correct) return '<span class="qr-badge ok">答對</span>';
    if (result.earned > 0) return '<span class="qr-badge part">部分得分</span>';
    return '<span class="qr-badge no">答錯</span>';
  }

  function linesHtml(question, value, expected) {
    return V.answerLines(question, value, expected).map(function (line) {
      var mark = line.correct === null ? '' : (line.correct ? ' ✓' : ' ✗');
      return '<div class="qr-ans">' +
        (line.label ? '<span class="label">' + V.esc(line.label) + '：</span>' : '') +
        V.esc(line.text) + mark + '</div>';
    }).join('');
  }

  function isBlank(value) {
    return value === null || value === undefined || value === '' ||
      (Array.isArray(value) && value.every(isBlank));
  }

  // 單選題列出全部選項，直接標出正確答案和學生選的（showGiven=false 只標正解）
  function optionsHtml(q, given, expected, showGiven) {
    return '<ul class="qr-opts">' + (q.options || []).map(function (option, i) {
      var part = V.optionParts(option, i);
      var right = i === expected, mine = showGiven && i === given;
      return '<li class="qr-opt' + (right ? ' right' : mine ? ' wrong' : '') + '"><span class="qe-key">' +
        V.esc(part.key) + '</span><span class="grow">' + V.esc(part.text) + '</span>' +
        (mine ? '<span class="qr-tag">你的答案' + (right ? ' ✓' : ' ✗') + '</span>' : '') +
        (right ? '<span class="qr-tag">正確答案</span>' : '') + '</li>';
    }).join('') + '</ul>' + (showGiven && isBlank(given) ? '<div class="qr-ans muted">這題未作答</div>' : '');
  }

  function answerBlock(q, given, expected) {
    if (q.type === 'single') return optionsHtml(q, given, expected, true);
    return '<div class="qr-pair"><div><div class="qr-ans"><span class="label">你的答案</span></div>' +
      linesHtml(q, given, expected) + '</div><div><div class="qr-ans"><span class="label">正確答案</span></div>' +
      linesHtml(q, expected, undefined) + '</div></div>';
  }

  // 題號對錯總覽和「只看答錯」篩選；列印也會照目前的篩選
  function bindTools(el) {
    var tools = el.querySelector && el.querySelector('.qr-tools');
    if (!tools) return;
    function filter(wrongOnly) {
      tools.querySelectorAll('[data-filter]').forEach(function (btn) {
        btn.setAttribute('aria-pressed', String((btn.getAttribute('data-filter') === 'wrong') === wrongOnly));
      });
      var used = {};
      el.querySelectorAll('.qr-q').forEach(function (card) {
        card.hidden = wrongOnly && card.getAttribute('data-ok') === '1';
        if (!card.hidden) used[card.getAttribute('data-pid')] = true;
      });
      el.querySelectorAll('.qr-passage').forEach(function (box) {
        box.hidden = !used[box.getAttribute('data-pid')];
      });
    }
    tools.addEventListener('click', function (event) {
      var btn = event.target.closest('button');
      if (!btn) return;
      if (btn.hasAttribute('data-filter')) { filter(btn.getAttribute('data-filter') === 'wrong'); return; }
      var card = el.querySelector('.qr-q[data-n="' + btn.getAttribute('data-goto') + '"]');
      if (!card) return;
      if (card.hidden) filter(false);
      var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      card.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
      card.focus({ preventScroll: true });
    });
  }

  // 名稱都在 4 個字以內就直接寫在角上；有比較長的就用數字，另外在圖下說明
  function shortNames(rows) {
    return rows.every(function (row) { return String(row.skill).length <= 4; });
  }

  function radar(rows) {
    if (rows.length < 3 || rows.length > 8) return '';
    var named = shortNames(rows);
    function point(i, r) {
      var angle = 2 * Math.PI * i / rows.length;
      return [100 + r * Math.sin(angle), 100 - r * Math.cos(angle)];
    }
    return '<svg class="radar" aria-hidden="true" viewBox="0 0 200 200">' +
      [100, 75, 50, 25, null].map(function (level) {
        var points = rows.map(function (row, i) {
          return point(i, .74 * (level === null ? row.percent : level)).join(',');
        });
        return '<polygon points="' + points.join(' ') + '" fill="' + 'none" class="' + (level ? 'grid' : 'shape') + '"/>';
      }).join('') + rows.map(function (row, i) {
        var p = point(i, named ? 84 : 90), side = Math.sin(2 * Math.PI * i / rows.length);
        return '<text text-anchor="' + (!named || Math.abs(side) < .1 ? 'middle' : side > 0 ? 'start' : 'end') +
          '" x="' + p[0] + '" y="' + (p[1]+5) + '">' + (named ? V.esc(row.skill) : i+1) + '</text>';
      }).join('') + '</svg>';
  }

  function render(el, submission, opts) {
    opts = opts || {};
    var s = normalize(submission);
    var byId = {};
    s.questions.forEach(function (q) { byId[q.id] = q; });
    var passageById = {};
    s.passages.forEach(function (p) { passageById[p.id] = p; });

    var percent = V.pct(s.score, s.maxScore);
    var tally = { right: 0, wrong: 0, blank: 0 };
    var states = s.results.map(function (r) {
      var given = r.given !== undefined ? r.given : s.answers[r.id];
      var state = r.correct ? 'right' : isBlank(given) ? 'blank' : 'wrong';
      tally[state]++;
      return state;
    });
    var STATE_TEXT = { right: '答對', wrong: '答錯', blank: '未作答' };

    var head = '<div class="qr-head">' +
      (opts.printable && (s.name || s.account)
        ? '<div>學生：' + V.esc(s.name || s.account) +
          (s.name && s.account ? '（' + V.esc(s.account) + '）' : '') + '</div>' : '') +
      '<div class="qr-score"><i class="qr-ring" aria-hidden="true" data-p="' + percent + '%" style="--score:' + percent + '%"></i><span class="qr-num">' +
        V.fmtScore(s.score) + '</span> <small>/ ' + V.fmtScore(s.maxScore) + ' 分（' + percent + '%）</small></div>' +
      '<div class="muted">' +
        [V.examLabel(s.exam), V.fmtDate(s.submittedAt)].filter(Boolean).map(V.esc).join('・') +
      '</div>' +
      (states.length ? '<div class="qr-tally">' + ['right', 'wrong', 'blank'].map(function (k) {
        return '<span class="' + k + '"><strong>' + tally[k] + '</strong> ' + STATE_TEXT[k] + '</span>';
      }).join('') + '</div>' : '');

    var skillRows = V.bySkillRows(s.bySkill);
    if (skillRows.length) {
      var chart = opts.printable ? '' : radar(skillRows);
      var named = shortNames(skillRows);
      var weak = skillRows.find(function (r) { return r.max > 0 && r.percent < 100 && r.skill !== '未分類'; });
      head += '<h2>能力分數</h2>' + (weak && !opts.printable ?
        '<p class="tip">下次練習建議優先加強「' + V.esc(weak.skill) + '」。</p>' : '') +
        '<div class="distribution">' + (chart ? (named ? '<div class="named">' + chart + '</div>' : '<div>' + chart + '<p class="skill-key">從頂端順時針依序為 ' +
          skillRows.map(function (r,i) { return (i+1) + ' ' + V.esc(r.skill); }).join('、') + '</p></div>') : '') + '<div>' + skillRows.map(function (row, i) {
        return '<div class="qr-skill"><span class="name">' + (chart && !named ? (i+1) + '. ' : '') + V.esc(row.skill) + '</span>' +
          '<span class="qr-bar"><i style="width:' + row.percent + '%"></i></span>' +
          '<span class="nums">' + V.fmtScore(row.earned) + ' / ' +
          V.fmtScore(row.max) + '（' + row.percent + '%）</span></div>';
      }).join('') + '</div></div>';
    }
    head += '</div>';
    if (states.length) {
      head += '<div class="qr-tools no-print"><div class="qr-map" role="group" aria-label="題號，點選可跳到該題">' +
        states.map(function (state, i) {
          return '<button type="button" class="qr-dot ' + state + '" data-goto="' + (i + 1) + '" aria-label="第 ' + (i + 1) + ' 題，' +
            STATE_TEXT[state] + '">' + (i + 1) + '</button>';
        }).join('') + '</div>' + (tally.right && tally.right < states.length
          ? '<div class="seg" role="group" aria-label="篩選題目"><button type="button" data-filter="all" aria-pressed="true">全部 ' + states.length +
            '</button><button type="button" data-filter="wrong" aria-pressed="false">只看沒答對 ' + (states.length - tally.right) + '</button></div>' : '') +
        '</div>';
    }

    var shownPassages = {};
    var body = s.results.map(function (result, i) {
      var q = byId[result.id] || {};
      var passage = q.passageId ? passageById[q.passageId] : null;
      var passageHtml = '';
      if (passage && !shownPassages[passage.id]) {
        shownPassages[passage.id] = true;
        var g = V.splitGlossary(passage.text);
        var inner = '<div class="passage"><strong>' + V.esc(passage.title) +
          '</strong>' + (passage.image
            ? V.imageHtml(passage.image, passage.title, 'qr-passage-img', !opts.printable) +
              (opts.printable ? '' : '<span class="qe-img-hint">點圖可放大</span>')
            : '\n') + V.esc(g.body) + '</div>' + (g.notes.length
            ? '<aside class="qe-gloss" aria-label="註"><div class="qe-gloss-h">註</div>' +
              g.notes.map(function (n) { return '<div>' + V.esc(n) + '</div>'; }).join('') +
              '</aside>'
            : '');
        passageHtml = opts.review ? '<div class="review-passage">' + inner + '</div>'
          : opts.printable ? inner
          : '<details><summary>文章：' + V.esc(passage.title) + '</summary>' +
            inner + '</details>';
      }
      var given = result.given !== undefined ? result.given : s.answers[result.id];
      var expected = result.expected !== undefined ? result.expected : result.answer;
      // 文章自成一塊：篩選只看錯題時，文章才不會跟著第一題一起被藏掉
      var before = passageHtml && !opts.review
        ? '<div class="qr-passage" data-pid="' + V.esc(q.passageId) + '">' + passageHtml + '</div>' : '';
      return before + '<div class="qr-q' + (opts.review && passageHtml ? ' has-passage' : '') + '" tabindex="-1" data-n="' + (i + 1) +
        '" data-ok="' + (result.correct ? 1 : 0) + '" data-pid="' + V.esc(q.passageId || '') + '">' +
        (opts.review ? '<div class="row"><strong>第 ' + opts.number + ' 題</strong>' +
          '<span class="review-mark">' + (opts.showAnswer ? badge(result) : '') + '</span></div>' :
        '<div class="row"><strong>第 ' + (i + 1) + ' 題</strong>' + badge(result) +
'<span class="muted">' + V.fmtScore(result.earned) + ' / ' +
          V.fmtScore(result.max) + ' 分' +
          (q.skill ? '・' + V.esc(q.skill) : '') + '</span></div>') +
        (opts.review ? passageHtml + '<div class="review-main">' : '') +
        '<div class="stem">' + V.esc(q.stem || '') +
          (q.image ? V.imageHtml(q.image, '題目圖片', '', !opts.printable) : '') + '</div>' +
        (opts.review ? '<div class="review-options">' + (q.type === 'match' || q.type === 'order' || !q.options ? (q.options || []).map(function (option) {
          return '<p>' + V.esc(option) + '</p>';
        }).join('') : optionsHtml(q, given, expected, false)) + '</div><div class="school-editor"></div><div class="review-given">' +
          (opts.showAnswer ? '學生答案' + linesHtml(q, given, expected) : '') + '</div>' +
          '<div class="qr-ans"><span class="label">正確答案</span></div>' + linesHtml(q, expected, undefined) :
          answerBlock(q, given, expected)) +
        (result.explanation || q.explanation
          ? '<div class="qr-explain">詳解：' +
            V.esc(result.explanation || q.explanation) + '</div>' : '') +
        (opts.review ? '</div>' : '') + '</div>';
    }).join('');

    el.innerHTML = '<div class="qr">' + (opts.review ? '' : head) + body + '</div>';
    if (opts.review) return;
    bindTools(el);
    if (typeof window !== 'undefined' && window.QuizUI) {
      window.QuizUI.enhanceResult(el, { celebrate: opts.celebrate, percent: percent });
    }
  }

  return { render: render };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = QuizResult;
} else if (typeof window !== 'undefined') {
  window.QuizResult = QuizResult;
}
