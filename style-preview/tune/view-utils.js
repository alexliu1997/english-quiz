'use strict';

// 畫面共用純函式（index.html / teacher.html / result-view.js 共用，可在 Node 直接測）。
// 瀏覽器掛 window.QuizView，Node 用 module.exports。

var QuizView = (function () {
  function esc(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // 文章最後的單字註釋：一行「【註】」之後每行一個單字。
  // 回傳 {body, notes}；沒有【註】就整篇當內文。
  function splitGlossary(text) {
    var t = String(text === null || text === undefined ? '' : text);
    var m = t.match(/\n*^【註】[ \t]*$/m);
    if (!m) return { body: t, notes: [] };
    var body = t.slice(0, m.index).replace(/\s+$/, '');
    var notes = t.slice(m.index + m[0].length).split('\n')
      .map(function (x) { return x.trim(); })
      .filter(function (x) { return x; });
    return { body: body, notes: notes };
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  // 秒數 -> mm:ss（超過 59 分鐘時分鐘照樣往上加，例如 75:00）
  function fmtClock(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    return pad2(Math.floor(sec / 60)) + ':' + pad2(sec % 60);
  }

  // 時間戳（毫秒）或日期字串 -> 2026/12/14 10:30；無效回 ''
  function fmtDate(v) {
    var t = typeof v === 'number' ? v : Date.parse(v);
    if (!isFinite(t)) return '';
    var d = new Date(t);
    return d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function pct(earned, max) {
    if (!max || max <= 0) return 0;
    return Math.round(earned / max * 100);
  }

  // bySkill: { skill: {earned, max} } -> [{skill, earned, max, percent}]
  // 依百分比由低到高排（弱的先看），同分依 skill 名稱排，結果穩定。
  function bySkillRows(bySkill) {
    return Object.keys(bySkill || {}).map(function (skill) {
      var v = bySkill[skill] || {};
      var earned = Number(v.earned) || 0;
      var max = Number(v.max) || 0;
      return { skill: skill, earned: earned, max: max, percent: pct(earned, max) };
    }).sort(function (a, b) {
      if (a.percent !== b.percent) return a.percent - b.percent;
      return a.skill < b.skill ? -1 : (a.skill > b.skill ? 1 : 0);
    });
  }

  // 句子重組：索引陣列 -> 排好的句子（標點前面不空格）；沒選的位置用底線
  function orderText(question, value) {
    if (!Array.isArray(value) || value.every(function (k) { return k === null || k === undefined; })) return '（未作答）';
    return value.map(function (k) {
      var piece = (question.options || [])[k];
      return piece === undefined ? '＿＿' : String(piece);
    }).join(' ').replace(/ ([,.!?;:])/g, '$1');
  }

  // 單一答案值 -> 顯示文字（不含題型脈絡的版本，match 請用 answerLines）
  function answerText(question, value) {
    if (value === null || value === undefined || value === '') return '（未作答）';
    if (!question) return String(value);
    if (question.type === 'single') {
      var opt = (question.options || [])[value];
      return opt === undefined ? String(value) : String(opt);
    }
    if (question.type === 'order') return orderText(question, value);
    if (question.type === 'fill') {
      // 正確答案可能是 'a|b' 多種寫法，顯示時用「／」隔開
      return String(value).split('|').join('／');
    }
    return String(value);
  }

  // 一題的答案 -> [{label, text, correct}]，match 每個 item 一列，其餘一列。
  // expected 給了才判斷每一列對錯（match 逐項），沒給 correct 為 null。
  function answerLines(question, value, expected) {
    if (question && question.type === 'order') {
      var sentence = orderText(question, value);
      return [{ label: '', text: sentence,
        correct: expected === undefined ? null : sentence === orderText(question, expected) }];
    }
    if (!question || question.type !== 'match') {
      return [{
        label: '',
        text: answerText(question, value),
        correct: expected === undefined ? null
          : String(value) === String(expected) ||
            (question && question.type === 'fill' &&
              String(expected).split('|').map(function (s) {
                return s.trim().toLowerCase();
              }).indexOf(String(value || '').trim().toLowerCase()) !== -1)
      }];
    }
    var given = Array.isArray(value) ? value : [];
    var want = Array.isArray(expected) ? expected : [];
    return (question.items || []).map(function (item, i) {
      var opt = (question.options || [])[given[i]];
      return {
        label: String(item),
        text: opt === undefined ? '（未作答）' : String(opt),
        correct: expected === undefined ? null : given[i] === want[i]
      };
    });
  }

  // 選項「(A) go」-> {key:'A', text:'go'}；沒寫代號就照順序給 A、B、C…
  function optionParts(option, index) {
    var text = String(option === null || option === undefined ? '' : option);
    var m = text.match(/^\s*[(（]([A-Za-z])[)）]\s*/);
    var rest = m ? text.slice(m[0].length) : text;
    return { key: m ? m[1].toUpperCase() : String.fromCharCode(65 + index), text: rest || text };
  }

  // 題目圖片。image-manifest.js 有這張圖時：先給尺寸（載入時版面不跳動）、優先用較小的 WebP；
  // 沒有登記的新圖就照原網址顯示。
  function imageInfo(src) {
    var table = typeof window !== 'undefined' && window.QuizImages;
    var m = table && String(src).match(/(?:^|\/)(images\/(?:papers\/)?[^\/?#]+\.png)$/);
    return (m && Object.prototype.hasOwnProperty.call(table, m[1]) && table[m[1]]) || null;
  }
  function webpOf(src) {
    var info = imageInfo(src);
    return info && info[2] ? String(src).replace(/\.png$/, '.webp') : '';
  }
  function imageHtml(src, alt, cls, lazy) {
    var info = imageInfo(src), webp = webpOf(src);
    var img = '<img' + (cls ? ' class="' + cls + '"' : '') + ' alt="' + esc(alt) + '" src="' + esc(src) +
      '" tabindex="0" role="button" decoding="async"' + (lazy ? ' loading="lazy"' : '') +
      (info ? ' width="' + info[0] + '" height="' + info[1] + '"' : '') + ' data-zoom="' + esc(src) + '">';
    return webp ? '<picture><source type="image/webp" srcset="' + esc(webp) + '">' + img + '</picture>' : img;
  }

  // 得分率小標籤（紀錄清單用）
  function scorePill(s) {
    var n = pct(s.score, s.maxScore);
    return '<span class="score-pill ' + (n >= 80 ? 'high' : n >= 60 ? 'mid' : 'low') + '" style="--p:' + n + '%">' + n + '%</span>';
  }

  // 作答紀錄依 submittedAt 由新到舊（不改原陣列）
  function sortSubmissions(list) {
    return (list || []).slice().sort(function (a, b) {
      return (Number(b.submittedAt) || 0) - (Number(a.submittedAt) || 0);
    });
  }

  // 分數顯示：整數不帶小數點，非整數最多一位
  function fmtScore(n) {
    n = Number(n) || 0;
    return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
  }

  // 'a, b，c' -> ['a','b','c']（能力標籤輸入用，空字串回 []）
  function splitTags(text) {
    return String(text || '').split(/[,，、]/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return s !== ''; });
  }

  // 成卷清單：沒做過的排前面，做過的排後面；各自維持原本順序。
  // done 依這位學生自己的作答紀錄（mode=paper 且 paperId 相同）。
  function orderPapers(papers, submissions) {
    var done = {};
    (submissions || []).forEach(function (s) {
      if (s && s.mode === 'paper' && s.paperId) done[s.paperId] = true;
    });
    var rows = (papers || []).map(function (paper) {
      return { paper: paper, done: !!done[paper.id] };
    });
    return rows.filter(function (r) { return !r.done; })
      .concat(rows.filter(function (r) { return r.done; }));
  }

  // 卷子類別：卷子分頁 category 欄寫「考古題」就是考古題，寫其他字就是模擬題。
  // 欄位空白（或還沒加這欄）時看名稱，有「考古題」三個字就算考古題。
  function paperCategory(paper) {
    var c = paper && paper.category ? String(paper.category).trim() : '';
    if (c === '學校考卷') return c;
    if (c) return c === '考古題' ? '考古題' : '模擬題';
    return paper && /考古題/.test(String(paper.title || '')) ? '考古題' : '模擬題';
  }

  // 考試的顯示名稱。試算表分頁和指派仍用原本的考試代號（例如 SAT），只改畫面上的字。
  var EXAM_LABELS = { 'SAT': 'SAT（R&W）' };
  function examLabel(exam) {
    var key = String(exam == null ? '' : exam);
    return Object.prototype.hasOwnProperty.call(EXAM_LABELS, key) ? EXAM_LABELS[key] : key;
  }

  // 同一頁放大圖片：帶 data-zoom 的圖片被點時，蓋一層暗底顯示原圖。
  // 點圖片以外的地方、按 ×、或按 Esc 都會關掉；作答畫面不會重畫，進度不受影響。
  // doc 是 document（測試時傳假的），同一個 doc 只裝一次。
  function setupLightbox(doc) {
    if (!doc) return null;
    if (doc.__quizLightbox) return doc.__quizLightbox;
    var box = null;
    var bodyOverflow = '';
    function onKey(e) {
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        close();
      }
    }
    function close() {
      if (!box) return;
      if (box.close) box.close();
      if (box.parentNode) box.parentNode.removeChild(box);
      box = null;
      doc.removeEventListener('keydown', onKey);
      if (doc.body && doc.body.style) doc.body.style.overflow = bodyOverflow;
    }
    function open(src, alt) {
      close();
      box = doc.createElement('dialog');
      box.className = 'qz-lightbox';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-modal', 'true');
      box.setAttribute('aria-label', alt || '放大圖片');
      box.innerHTML = '<img class="qz-lightbox-img" src="' + esc(webpOf(src) || src) + '" alt="' + esc(alt || '') +
        '"><button type="button" class="qz-lightbox-x" aria-label="關閉">×</button>';
      box.addEventListener('cancel', function (event) {
        event.preventDefault();
        close();
      });
      var opened = box;
      box.addEventListener('click', function (e) {
        var t = e && e.target;
        var isImg = t && t !== opened && t.className === 'qz-lightbox-img';
        if (!isImg) return close();
        opened.classList.toggle('original');
      });
      doc.addEventListener('keydown', onKey);
      if (doc.body && doc.body.style) {
        bodyOverflow = doc.body.style.overflow || '';
        doc.body.style.overflow = 'hidden'; // 背景不跟著捲
      }
      doc.body.appendChild(box);
      if (box.showModal) box.showModal();
    }
    doc.addEventListener('keydown', function (e) {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('img[data-zoom]')) {
        e.preventDefault();
        e.target.click();
      }
    });
    doc.addEventListener('click', function (e) {
      var t = e && e.target;
      var src = t && t.getAttribute ? t.getAttribute('data-zoom') : '';
      if (!src) return;
      if (e.preventDefault) e.preventDefault();
      open(src, t.getAttribute('alt'));
    });
    doc.__quizLightbox = { open: open, close: close, isOpen: function () { return !!box; } };
    return doc.__quizLightbox;
  }

  // 老師檢討模式的試卷分區：每位學生一區，列出名單有他的卷子（上傳時間新到舊，沒日期排最後）；
  // 名單空白的卷子（考古題、模擬題）放最後的「共用卷子」，維持原本順序。
  // exams 是 listExams 的 exams，students 是 listStudents 的 students。
  function reviewSections(exams, students) {
    var papers = [];
    (exams || []).forEach(function (exam) {
      (exam.papers || []).forEach(function (p) {
        papers.push({ id: p.id, label: examLabel(exam.exam) + ' · ' + p.title,
          students: Array.isArray(p.students) ? p.students : [],
          uploadedAt: Number(p.uploadedAt) || 0, order: papers.length });
      });
    });
    function byDate(a, b) {
      if (a.uploadedAt !== b.uploadedAt) {
        if (!a.uploadedAt) return 1;
        if (!b.uploadedAt) return -1;
        return b.uploadedAt - a.uploadedAt;
      }
      return a.order - b.order;
    }
    var known = {};
    var sections = (students || []).map(function (s) {
      known[s.account] = true;
      return { account: s.account, label: s.name + '（' + s.account + '）' };
    });
    papers.forEach(function (p) {
      p.students.forEach(function (a) {
        if (!known[a]) {
          known[a] = true;
          sections.push({ account: a, label: a + '（找不到這個帳號）', missing: true });
        }
      });
    });
    sections.forEach(function (sec) {
      sec.papers = papers.filter(function (p) { return p.students.indexOf(sec.account) !== -1; })
        .sort(byDate);
    });
    sections.push({ account: '', label: '共用卷子', shared: true,
      papers: papers.filter(function (p) { return !p.students.length; }) });
    return sections;
  }

  return {
    reviewSections: reviewSections,
    setupLightbox: setupLightbox,
    examLabel: examLabel, optionParts: optionParts,
    imageHtml: imageHtml, webpOf: webpOf, scorePill: scorePill,
    orderPapers: orderPapers, paperCategory: paperCategory,
    esc: esc, splitGlossary: splitGlossary, fmtClock: fmtClock, fmtDate: fmtDate, pct: pct,
bySkillRows: bySkillRows, answerText: answerText, answerLines: answerLines,
    sortSubmissions: sortSubmissions, fmtScore: fmtScore, splitTags: splitTags
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = QuizView;
} else if (typeof window !== 'undefined') {
  window.QuizView = QuizView;
  if (typeof document !== 'undefined') QuizView.setupLightbox(document);
}
