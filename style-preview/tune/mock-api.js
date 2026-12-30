'use strict';

// 假後端：介面與 api-client.js 相同（init / call / logout / getToken / onAuthError），
// 在記憶體（有 localStorage 時同步存一份，讓 index/teacher 兩頁共用同一份假資料）
// 實作第二批所有 action，?mock=1 時不連網路就能完整操作。
// 假帳號：學生 student01 / 123456（已指派會考、SAT）、老師 teacher01 / 123456。
// 重置假資料：QuizMock.reset()，或開頁面時加 &mockReset=1（頁面有處理）。

var QuizMock = (function () {
  var splitTags = typeof module !== 'undefined' && module.exports
    ? require('./view-utils.js').splitTags : QuizView.splitTags;
  var TOKEN_KEY = 'quizToken';
  var DB_KEY = 'quizStylePreviewDb';
  var EXAMS = ['會考', '學測', 'SAT', '多益', '雅思'];
  var db = null;

  function q(id, exam, type, stem, extra) {
    var base = {
      id: id, exam: exam, type: type, stem: stem, image: '', options: [],
      items: [], answer: null, explanation: '', difficulty: 2, skill: '字彙',
      passageId: '', points: 1
    };
    Object.keys(extra || {}).forEach(function (k) { base[k] = extra[k]; });
    return base;
  }

  function seed() {
    if (window.PREVIEW_SEED) return window.PREVIEW_SEED();
    return {
      seq: 100,
      accounts: [
        { account: 'student01', password: '123456', name: '王小明', role: 'student', token: '', createdAt: 1797000000000 },
        { account: 'teacher01', password: '123456', name: '陳老師', role: 'teacher', token: '', createdAt: 1797000000000 }
      ],
      assigns: [
        { account: 'student01', exam: '會考' },
        { account: 'student01', exam: 'SAT' }
      ],
      passages: [{
        id: 'mp1', title: 'A Small Library',
        text: 'Mia opened a small library in her town last year. At first, only a few ' +
          'people came. Then she started a reading club for children on Saturdays, ' +
          'and soon the library was full every weekend.'
      }],
      questions: [
        q('m1', '會考', 'single', 'Why did more people come to the library?', {
          passageId: 'mp1', skill: '推論', difficulty: 2,
          options: ['It moved to a bigger building.', 'A children\'s reading club started.', 'Books became free.', 'It opened at night.'],
          answer: 1, explanation: '文章說她週六辦兒童讀書會，之後圖書館每週末都滿了。'
        }),
        q('m2', '會考', 'single', 'When was the library full?', {
          passageId: 'mp1', skill: '主旨', difficulty: 1,
          options: ['Every morning', 'On weekdays', 'Every weekend', 'Only in summer'],
          answer: 2, explanation: '最後一句：the library was full every weekend。'
        }),
        q('m3', '會考', 'fill', 'Fill in the blank: ___ the rain, we went hiking.', {
          skill: '字彙', difficulty: 3, answer: 'despite|in spite of',
          explanation: 'despite / in spite of + 名詞，表示「儘管」。'
        }),
        q('m4', '會考', 'match', 'Match each word with its meaning.', {
          skill: '字彙', difficulty: 2,
          items: ['brave', 'quiet', 'fast'], options: ['快速的', '安靜的', '勇敢的'],
          answer: [2, 1, 0], explanation: 'brave=勇敢的、quiet=安靜的、fast=快速的。'
        }),
        q('m5', '會考', 'single', 'She ___ to school by bus every day.', {
          skill: '文法', difficulty: 1,
          options: ['go', 'goes', 'going', 'gone'], answer: 1,
          explanation: '主詞第三人稱單數，現在式動詞加 -es。'
        }),
        q('o1', '會考', 'order', '這張照片捕捉到她的笑容。', {
          skill: '文法', difficulty: 1,
          options: ['her', 'The photo', 'smile.', 'captured'], answer: [1, 3, 0, 2],
          explanation: '主詞 The photo＋動詞 captured＋受詞 her smile。'
        }),
        q('o2', '會考', 'order', '我們晚餐後沿著河邊散步。', {
          skill: '文法', difficulty: 2,
          options: ['after', 'We', 'dinner.', 'along the river', 'walked'], answer: [1, 4, 3, 0, 2],
          explanation: '英文的地點通常放在時間前面：along the river（地點）→ after dinner（時間）。'
        }),
        q('o3', '會考', 'order', '你知道最近的書店在哪裡嗎？', {
          skill: '文法', difficulty: 3,
          options: ['the nearest bookstore', 'know', 'is?', 'Do you', 'where'], answer: [3, 1, 4, 0, 2],
          explanation: '問句放進句子裡時，用「主詞＋動詞」的順序：where the nearest bookstore is，不是 where is…。'
        }),
        q('s1', 'SAT', 'single', 'The scientist\'s theory was ___ by new evidence.', {
          skill: '字彙', difficulty: 4,
          options: ['supported', 'ignored', 'hidden', 'delayed'], answer: 0,
          explanation: 'supported by evidence：被證據支持。'
        }),
        q('s2', 'SAT', 'fill', 'Fill in the blank: The data ___ (suggest) a clear trend.', {
          skill: '文法', difficulty: 3, answer: 'suggest|suggests',
          explanation: 'data 在此作複數或不可數皆可，suggest / suggests 都接受。'
        }),
        q('s3', 'SAT', 'match', 'Match each word with its meaning.', {
          skill: '字彙', difficulty: 3,
          items: ['ancient', 'rapid', 'fragile'], options: ['脆弱的', '古老的', '快速的'],
          answer: [1, 2, 0], explanation: 'ancient=古老的、rapid=快速的、fragile=脆弱的。'
        }),
        q('s4', 'SAT', 'single', 'Which choice best states the main idea?', {
          skill: '主旨', difficulty: 3,
          options: ['Cities are noisy.', 'Green spaces improve city life.', 'Parks cost too much.', 'Trees grow slowly.'],
          answer: 1, explanation: '主旨題選涵蓋全文的敘述。'
        })
      ],
      papers: [
        { id: 'paper-hk1', exam: '會考', title: '會考練習卷一', questionIds: ['m1', 'm2', 'm3', 'm4', 'm5'], timeLimitMin: 10, category: '模擬題' },
        { id: 'paper-hk2', exam: '會考', title: '句子重組練習', questionIds: ['o1', 'o2', 'o3'], timeLimitMin: 5, category: '模擬題' },
        { id: 'paper-sat1', exam: 'SAT', title: 'SAT Practice 1', questionIds: ['s1', 's2', 's3', 's4'], timeLimitMin: 8 }
      ],
      submissions: []
    };
  }

  function storage() {
    try { return window.localStorage; } catch (e) { return null; }
  }
  function load() {
    if (db) return db;
    var s = storage();
    if (s) {
      try {
        var raw = s.getItem(DB_KEY);
        if (raw) { db = JSON.parse(raw); return db; }
      } catch (e) { /* 壞掉就重新 seed */ }
    }
    db = seed();
    save();
    return db;
  }
  function save() {
    var s = storage();
    if (s && db) { try { s.setItem(DB_KEY, JSON.stringify(db)); } catch (e) {} }
  }
  function reset() {
    db = seed();
    save();
    setToken('');
  }

  function getToken() {
    var s = storage();
    return s ? (s.getItem(TOKEN_KEY) || '') : (QuizMock._token || '');
  }
  function setToken(token) {
    QuizMock._token = token || '';
    var s = storage();
    if (!s) return;
    if (token) s.setItem(TOKEN_KEY, token);
    else s.removeItem(TOKEN_KEY);
  }

  function fail(message, code) {
    var e = new Error(message);
    e.isApiError = true;
    if (code) e.code = code;
    throw e;
  }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function nextId(prefix) { load().seq += 1; return prefix + load().seq; }

  function findAccount(account) {
    var found = null;
    load().accounts.forEach(function (a) { if (!found && a.account === account) found = a; });
    return found;
  }
  function requireAuth(params) {
    var token = params.token || getToken();
    var found = null;
    load().accounts.forEach(function (a) { if (!found && a.token && a.token === token) found = a; });
    if (!found) fail('登入已過期或無效，請重新登入', 'AUTH');
    return found;
  }
  function requireTeacher(user) {
    if (user.role !== 'teacher') fail('只有老師可以使用這個功能');
  }
  function assignedExams(account) {
    var set = {};
    load().assigns.forEach(function (r) {
      if (r.account !== account && r.account !== '*') return;
      if (r.exam.charAt(0) === '!') delete set[r.exam.slice(1)];
      else set[r.exam] = true;
    });
    return EXAMS.filter(function (e) { return set[e]; });
  }
  function requireExamAccess(user, exam) {
    if (EXAMS.indexOf(exam) === -1) fail('考試不存在：' + exam);
    if (user.role !== 'teacher' && assignedExams(user.account).indexOf(exam) === -1) {
      fail('你沒有被指派這場考試：' + exam);
    }
  }
  function strip(qn) {
    var c = clone(qn);
    delete c.answer;
    delete c.explanation;
    return c;
  }
  function passagesFor(questions) {
    var wanted = [];
    questions.forEach(function (qn) {
      if (qn.passageId && wanted.indexOf(qn.passageId) === -1) wanted.push(qn.passageId);
    });
    return load().passages.filter(function (p) { return wanted.indexOf(p.id) !== -1; })
      .map(clone);
  }
  function questionsByIds(ids) {
    var byId = {};
    load().questions.forEach(function (qn) { byId[qn.id] = qn; });
    return ids.map(function (id) {
      if (!byId[id]) fail('題目不存在：' + id);
      return byId[id];
    });
  }

  function grade(questions, answers) {
    var score = 0, maxScore = 0, bySkill = Object.create(null);
    var results = questions.map(function (qn) {
      var given = Object.prototype.hasOwnProperty.call(answers, qn.id) ? answers[qn.id] : null;
      var earned = 0;
      var max = qn.type === 'match' ? qn.points * qn.items.length : qn.points;
      if (qn.type === 'single' && given === qn.answer) earned = qn.points;
      if (qn.type === 'fill' && typeof given === 'string') {
        var norm = function (s) { return s.trim().toLowerCase().replace(/\s+/g, ' '); };
        if (qn.answer.split('|').map(norm).indexOf(norm(given)) !== -1) earned = qn.points;
      }
      if (qn.type === 'order' && Array.isArray(given) && given.length === qn.answer.length &&
          given.every(function (k, i) { return qn.options[k] === qn.options[qn.answer[i]]; })) earned = qn.points;
      if (qn.type === 'match' && Array.isArray(given)) {
        qn.answer.forEach(function (want, i) { if (given[i] === want) earned += qn.points; });
      }
      score += earned; maxScore += max;
      var skills = Array.from(new Set(splitTags(qn.skill)));
      if (!skills.length) skills.push('未分類');
      skills.forEach(function (skill) {
        if (!bySkill[skill]) bySkill[skill] = { earned: 0, max: 0 };
        bySkill[skill].earned += earned;
        bySkill[skill].max += max;
      });
      return {
        id: qn.id, earned: earned, max: max, correct: earned === max,
        given: clone(given), expected: clone(qn.answer),
        answer: clone(qn.answer), explanation: qn.explanation
      };
    });
    return { score: score, maxScore: maxScore, bySkill: bySkill, results: results };
  }

  function review(p, user, writing) {
    requireTeacher(user);
    var data = load();
    var paper = data.papers.find(function (item) { return item.id === p.paperId; });
    if (!paper) fail('找不到卷子');
    var student = p.account && findAccount(p.account);
    if ((writing || p.account) && (!student || student.role === 'teacher')) fail('請選擇學生');
    var questions = questionsByIds(paper.questionIds);
    var key = JSON.stringify([paper.id, p.account]);
    if (!data.school) data.school = {};
    var row = data.school[key] || {answers:{}, revision:''};
    if (writing) {
      if (row.revision !== (p.revision || '')) fail('答案已更新');
      row = data.school[key] = {answers:clone(p.answers), revision:nextId('revision-')};
      save();
    }
    var latest = data.submissions.slice().reverse().find(function (s) {
      return s.account === p.account && s.mode === 'paper' && s.paperId === paper.id;
    });
    function mark(answers) {
      var results = grade(questions, answers).results;
      return { answers:answers, results:results,
        correctCount:results.filter(function (r) { return r.correct; }).length };
    }
    var online = latest ? mark(latest.answers) : null;
    if (online) online.submittedAt = latest.submittedAt;
    return clone({paper:paper, questions:questions, passages:passagesFor(questions),
      school:mark(row.answers), online:online, revision:row.revision});
  }

  var actions = {
    reviewPaper: function (p, user) { return review(p, user, false); },
    saveSchoolAnswers: function (p, user) { return review(p, user, true); },
    register: function (p) {
      if (!/^[a-z0-9_]{3,20}$/.test(p.account || '')) fail('帳號需為 3–20 字小寫英數或底線');
      if (!p.password || p.password.length < 6) fail('密碼至少 6 字');
      if (!p.name || !String(p.name).trim()) fail('請填寫姓名');
      if (findAccount(p.account)) fail('帳號已存在');
      load().accounts.push({
        account: p.account, password: p.password, name: String(p.name).trim(),
        role: 'student', token: '', createdAt: Date.now()
      });
      save();
      return { account: p.account, name: String(p.name).trim(), role: 'student' };
    },
    login: function (p) {
      var a = findAccount(p.account || '');
      if (!a || a.password !== p.password) fail('帳號或密碼錯誤');
      a.token = nextId('mock-token-');
      save();
      setToken(a.token);
      return { token: a.token, account: a.account, name: a.name, role: a.role };
    },
    listExams: function (p, user) {
      var data = load();
      var exams = user.role === 'teacher' ? EXAMS.slice() : assignedExams(user.account);
      return {
        exams: exams.map(function (exam) {
          return {
            exam: exam,
            types: Array.from(new Set(data.questions.filter(function (qn) { return qn.exam === exam; })
              .map(function (qn) { return qn.type; }))).sort(),
            skills: Array.from(new Set(data.questions.filter(function (qn) {
              return qn.exam === exam;
            }).flatMap(function (qn) { return splitTags(qn.skill); }))).sort(),
            papers: data.papers.filter(function (paper) { return paper.exam === exam; })
              .map(function (paper) {
                return {
                  id: paper.id, title: paper.title,
                  questionCount: paper.questionIds.length,
                  timeLimitMin: paper.timeLimitMin,
                  category: paper.category || '',
                  students: user.role === 'teacher' ? (paper.students || []) : undefined,
                  uploadedAt: user.role === 'teacher' ? (paper.uploadedAt || 0) : undefined
                };
              })
          };
        })
      };
    },
    getPaper: function (p, user) {
      var paper = null;
      load().papers.forEach(function (x) { if (!paper && x.id === p.paperId) paper = x; });
      if (!paper) fail('找不到卷子');
      requireExamAccess(user, paper.exam);
      var questions = questionsByIds(paper.questionIds);
      return {
        paper: clone(paper),
        questions: questions.map(strip),
        passages: passagesFor(questions)
      };
    },
    compose: function (p, user) {
      var opts = p.opts || {};
      requireExamAccess(user, opts.exam || '');
      // 排除做過的題目（同 api.js 的 doneQuestionIds）
      var done = {};
      if (opts.excludeDone === true) {
        var keep = opts.keepSubmissionIds || [];
        load().submissions.forEach(function (s) {
          if (s.account !== user.account || keep.indexOf(s.id) !== -1) return;
          var results = s.result && s.result.results;
          if (opts.retryWrong === true && Array.isArray(results)) {
            results.forEach(function (r) { if (r.correct === true) done[r.id] = true; });
          } else s.questionIds.forEach(function (id) { done[id] = true; });
        });
      }
      var pool = load().questions.filter(function (qn) {
        if (done[qn.id]) return false;
        if (qn.exam !== opts.exam) return false;
        if (opts.types && opts.types.length && opts.types.indexOf(qn.type) === -1) return false;
        if (opts.skills && opts.skills.length && !splitTags(qn.skill).some(function (skill) {
          return opts.skills.indexOf(skill) !== -1;
        })) return false;
        if (opts.difficulties && opts.difficulties.length &&
            opts.difficulties.map(String).indexOf(String(qn.difficulty)) === -1) return false;
        return true;
      });
      // 題組不拆散：以 passageId 分組後整組取捨（同 compose.js 的原則，簡化版）
      var groups = [], byPassage = {};
      pool.forEach(function (qn) {
        if (qn.passageId) {
          if (!byPassage[qn.passageId]) { byPassage[qn.passageId] = []; groups.push(byPassage[qn.passageId]); }
          byPassage[qn.passageId].push(qn);
        } else groups.push([qn]);
      });
      var picked = [];
      groups.forEach(function (g) {
        if (picked.length + g.length <= (opts.count || 0)) picked = picked.concat(g);
      });
      return {
        exam: opts.exam,
        questionIds: picked.map(function (qn) { return qn.id; }),
        total: picked.length,
        shortBy: (opts.count || 0) - picked.length,
        excludeDone: opts.excludeDone === true,
        questions: picked.map(strip),
        passages: passagesFor(picked)
      };
    },
    submit: function (p, user) {
      var old = p.attemptId && load().submissions.find(function (s) {
        return s.account === user.account && s.attemptId === p.attemptId;
      });
      if (old) return clone(old.response);
      var questions, paperId = '', exam = '';
      if (p.mode === 'paper') {
        var paper = null;
        load().papers.forEach(function (x) { if (!paper && x.id === p.paperId) paper = x; });
        if (!paper) fail('找不到卷子');
        requireExamAccess(user, paper.exam);
        paperId = paper.id; exam = paper.exam;
        questions = questionsByIds(paper.questionIds);
      } else if (p.mode === 'auto') {
        questions = questionsByIds(p.questionIds || []);
        questions.forEach(function (qn) { requireExamAccess(user, qn.exam); });
        exam = questions.length ? questions[0].exam : '';
      } else fail('mode 需為 paper 或 auto');
      var answers = {};
      questions.forEach(function (qn) {
        if (p.answers && Object.prototype.hasOwnProperty.call(p.answers, qn.id)) {
          answers[qn.id] = p.answers[qn.id];
        }
      });
      var graded = grade(questions, answers);
      var submission = {
        id: nextId('mock-sub-'), account: user.account, name: user.name,
        mode: p.mode, exam: exam, paperId: paperId,
        questionIds: questions.map(function (qn) { return qn.id; }),
        answers: answers, score: graded.score, maxScore: graded.maxScore,
        result: {
          score: graded.score, maxScore: graded.maxScore,
          bySkill: graded.bySkill, results: graded.results
        },
        submittedAt: p.at || Date.now()
      };
      submission.attemptId = p.attemptId;
      submission.response = {
        submissionId: submission.id, mode: p.mode, exam: exam, paperId: paperId,
        questionIds: submission.questionIds, score: graded.score,
        maxScore: graded.maxScore, bySkill: graded.bySkill, results: graded.results,
        questions: clone(questions), passages: passagesFor(questions),
        name: user.name, submittedAt: submission.submittedAt
      };
      load().submissions.push(submission);
      save();
      return clone(submission.response);
    },
    mySubmissions: function (p, user) {
      return {
        submissions: load().submissions
          .filter(function (s) { return s.account === user.account; })
          .map(summary)
      };
    },
    getSubmission: function (p, user) {
      var found = null;
      load().submissions.forEach(function (s) { if (!found && s.id === p.id) found = s; });
      if (!found || (user.role !== 'teacher' && found.account !== user.account)) {
        fail('找不到作答紀錄');
      }
      var out = clone(found);
      var byId = {};
      load().questions.forEach(function (qn) { byId[qn.id] = qn; });
      out.questions = out.questionIds.filter(function (id) { return byId[id]; })
        .map(function (id) { return clone(byId[id]); });
      out.passages = passagesFor(out.questions);
      return { submission: out };
    },
    listStudents: function (p, user) {
      requireTeacher(user);
      return {
        students: load().accounts.filter(function (a) { return a.role !== 'teacher'; })
          .map(function (a) {
            return {
              account: a.account, name: a.name, role: 'student',
              createdAt: a.createdAt, exams: assignedExams(a.account)
            };
          })
      };
    },
    assign: function (p, user) {
      requireTeacher(user);
      validateTarget(p);
      var already = assignedExams(p.account).indexOf(p.exam) !== -1;
      if (!already) load().assigns.push({ account: p.account, exam: p.exam });
      save();
      return { account: p.account, exam: p.exam, already: already };
    },
    unassign: function (p, user) {
      requireTeacher(user);
      validateTarget(p);
      load().assigns.push({ account: p.account, exam: '!' + p.exam });
      save();
      return { account: p.account, exam: p.exam, removed: true };
    },
    resetPassword: function (p, user) {
      requireTeacher(user);
      var a = findAccount(p.account || '');
      if (!a) fail('找不到學生帳號：' + p.account);
      if (a.role === 'teacher') fail('不能重設老師的密碼');
      a.password = String(100000 + Math.floor(Math.random() * 900000));
      a.token = '';
      save();
      return { account: a.account, password: a.password };
    },
    listSubmissions: function (p, user) {
      requireTeacher(user);
      return {
        submissions: load().submissions
          .filter(function (s) { return !p.account || s.account === p.account; })
          .map(function (s) {
            var out = summary(s);
            out.account = s.account;
            return out;
          })
      };
    }
  };

  function summary(s) {
    return {
      id: s.id, mode: s.mode, exam: s.exam, paperId: s.paperId,
      questionIds: s.questionIds.slice(), score: s.score, maxScore: s.maxScore,
      submittedAt: s.submittedAt
    };
  }
  function validateTarget(p) {
    if (EXAMS.indexOf(p.exam) === -1) fail('考試不存在：' + p.exam);
    if (p.account !== '*') {
      var a = findAccount(p.account || '');
      if (!a) fail('找不到學生帳號：' + p.account);
      if (a.role === 'teacher') fail('老師帳號不需要指派考試');
    }
  }

  function init() { load(); }
  function logout() { setToken(''); }

  function call(action, params) {
    params = params || {};
    return Promise.resolve().then(function () {
      if (action === 'logout') { logout(); return {}; }
      if (!actions[action]) fail('未知 action：' + action);
      var user = (action === 'register' || action === 'login')
        ? null : requireAuth(params);
      return actions[action](params, user);
    }).catch(function (e) {
      if (e && e.code === 'AUTH') {
        setToken('');
        if (typeof QuizMock.onAuthError === 'function') QuizMock.onAuthError(e.message);
      }
      if (action === 'submit' && e.isApiError && !e.code) e.code = 'VALIDATION';
      throw e;
    });
  }

  return {
    init: init, call: call, logout: logout, getToken: getToken,
    reset: reset, onAuthError: null, _token: ''
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = QuizMock;
} else if (typeof window !== 'undefined') {
  window.QuizMock = QuizMock;
}
