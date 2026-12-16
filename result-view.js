'use strict';

// 結果頁元件：學生結果頁、老師檢討頁、列印頁共用。
// QuizResult.render(el, submission, { printable })
// submission 形狀（submit 回應或 getSubmission 的 submission 皆可）：
//   { score, maxScore, bySkill, results:[{id,earned,max,correct,given,expected,explanation}],
//     questions:[...含 options/items/passageId...], passages:[{id,title,text,image}],
//     exam, name, submittedAt }
// getSubmission 那包分數在 submission.result 裡，這裡自動攤平。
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

  function radar(rows) {
    if (rows.length < 3 || rows.length > 8) return '';
    function point(i, r) {
      var angle = 2 * Math.PI * i / rows.length;
      return [100 + r * Math.sin(angle), 100 - r * Math.cos(angle)];
    }
    return '<svg class="radar" aria-hidden="true" viewBox="0 0 200 200">' +
      [100, 75, 50, 25, null].map(function (level) {
        var points = rows.map(function (row, i) {
          return point(i, .74 * (level === null ? row.percent : level)).join(',');
        });
        return '<polygon points="' + points.join(' ') + '" fill="' + (level ? 'none' : '#99383230') +
          '" stroke="' + (level ? '#c4d7dc' : '#993832') + '"/>';
      }).join('') + rows.map(function (_, i) {
        var p = point(i, 90);
        return '<text text-anchor="middle" x="' + p[0] + '" y="' + (p[1]+5) + '">' + (i+1) + '</text>';
      }).join('') + '</svg>';
  }

  function render(el, submission, opts) {
    opts = opts || {};
    var s = normalize(submission);
    var byId = {};
    s.questions.forEach(function (q) { byId[q.id] = q; });
    var passageById = {};
    s.passages.forEach(function (p) { passageById[p.id] = p; });

    var head = '<div class="qr-head">' +
      (opts.printable && (s.name || s.account)
        ? '<div>學生：' + V.esc(s.name || s.account) +
          (s.name && s.account ? '（' + V.esc(s.account) + '）' : '') + '</div>' : '') +
      '<div class="qr-score"><i aria-hidden="true" style="--score:' + V.pct(s.score, s.maxScore) + '%"></i>' + V.fmtScore(s.score) +
        ' <small>/ ' + V.fmtScore(s.maxScore) + ' 分（' +
        V.pct(s.score, s.maxScore) + '%）</small></div>' +
      '<div class="muted">' +
        [s.exam, V.fmtDate(s.submittedAt)].filter(Boolean).map(V.esc).join('・') +
      '</div>';

    var skillRows = V.bySkillRows(s.bySkill);
    if (skillRows.length) {
      var chart = opts.printable ? '' : radar(skillRows);
      var weak = skillRows.find(function (r) { return r.max > 0 && r.percent < 100 && r.skill !== '未分類'; });
      head += '<h3>能力分數</h3>' + (weak && !opts.printable ?
        '<p class="tip">下次練習建議優先加強「' + V.esc(weak.skill) + '」。</p>' : '') +
        '<div class="distribution">' + (chart ? '<div>' + chart + '<p class="skill-key">從頂端順時針依序為 ' +
          skillRows.map(function (r,i) { return (i+1) + ' ' + V.esc(r.skill); }).join('、') + '</p></div>' : '') + '<div>' + skillRows.map(function (row, i) {
        return '<div class="qr-skill"><span class="name">' + (chart ? (i+1) + '. ' : '') + V.esc(row.skill) + '</span>' +
          '<span class="qr-bar"><i style="width:' + row.percent + '%"></i></span>' +
          '<span class="nums">' + V.fmtScore(row.earned) + ' / ' +
          V.fmtScore(row.max) + '（' + row.percent + '%）</span></div>';
      }).join('') + '</div></div>';
    }
    head += '</div>';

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
            ? '<img class="qr-passage-img" alt="' + V.esc(passage.title) + '" src="' +
              V.esc(passage.image) + '" tabindex="0" role="button" data-zoom="' + V.esc(passage.image) + '">' +
              (opts.printable ? '' : '<span class="qe-img-hint">點圖可放大</span>')
            : '\n') + V.esc(g.body) + '</div>' + (g.notes.length
            ? '<aside class="qe-gloss" aria-label="註"><div class="qe-gloss-h">註</div>' +
              g.notes.map(function (n) { return '<div>' + V.esc(n) + '</div>'; }).join('') +
              '</aside>'
            : '');
        passageHtml = opts.printable || opts.review
          ? inner
          : '<details><summary>文章：' + V.esc(passage.title) + '</summary>' +
            inner + '</details>';
      }
      var given = result.given !== undefined ? result.given : s.answers[result.id];
      var expected = result.expected !== undefined ? result.expected : result.answer;
      return '<div class="qr-q">' +
        (opts.review ? '<div class="row"><strong>第 ' + opts.number + ' 題</strong>' +
          '<span class="review-mark">' + (opts.showAnswer ? badge(result) : '') + '</span></div>' :
        '<div class="row"><strong>第 ' + (i + 1) + ' 題</strong>' + badge(result) +
'<span class="muted">' + V.fmtScore(result.earned) + ' / ' +
          V.fmtScore(result.max) + ' 分' +
          (q.skill ? '・' + V.esc(q.skill) : '') + '</span></div>') +
        passageHtml +
        '<div class="stem">' + V.esc(q.stem || '') +
          (q.image ? '<img alt="題目圖片" src="' + V.esc(q.image) + '" tabindex="0" role="button" data-zoom="' +
            V.esc(q.image) + '">' : '') + '</div>' +
        (opts.review ? '<div class="review-options">' + (q.options || []).map(function (option) {
          return '<p>' + V.esc(option) + '</p>';
        }).join('') + '</div><div class="school-editor"></div><div class="review-given">' +
          (opts.showAnswer ? '學生答案' + linesHtml(q, given, expected) : '') + '</div>' :
          '<div class="qr-ans"><span class="label">你的答案</span></div>' + linesHtml(q, given, expected)) +
        '<div class="qr-ans"><span class="label">正確答案</span></div>' +
        linesHtml(q, expected, undefined) +
        (result.explanation || q.explanation
          ? '<div class="qr-explain">詳解：' +
            V.esc(result.explanation || q.explanation) + '</div>' : '') +
        '</div>';
    }).join('');

    el.innerHTML = '<div class="qr">' + (opts.review ? '' : head) + body + '</div>';
  }

  return { render: render };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = QuizResult;
} else if (typeof window !== 'undefined') {
  window.QuizResult = QuizResult;
}
