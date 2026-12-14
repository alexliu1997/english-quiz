'use strict';

function mulberry32(seed) {
  var a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function includesValue(list, value) {
  return list.some(function (item) {
    return item === value || String(item) === String(value);
  });
}

function splitSkills(value) {
  return Array.from(new Set(String(value == null ? '' : value).split(/[,，、]/)
    .map(function (s) { return s.trim(); }).filter(Boolean)));
}

function collectExamSkills(questions) {
  var skills = new Set();
  questions.forEach(function (q) {
    splitSkills(q.skill).forEach(function (skill) { skills.add(skill); });
  });
  return Array.from(skills).sort();
}

function composeExam(questions, opts) {
  if (!Array.isArray(questions)) throw new Error('questions must be an array');
  opts = opts || {};
  if (!Number.isInteger(opts.count) || opts.count <= 0) {
    throw new Error('count must be a positive integer');
  }

  // 排除清單（例如學生做過的題目）：先拿掉再分組，題組只剩沒做過的題目。
  var excluded = {};
  (Array.isArray(opts.excludeIds) ? opts.excludeIds : []).forEach(function (id) {
    excluded[String(id)] = true;
  });

  var filtered = questions.filter(function (q) {
    if (excluded[String(q.id)]) return false;
    if (opts.exam !== undefined && opts.exam !== null && opts.exam !== '' &&
        q.exam !== opts.exam) return false;
    if (Array.isArray(opts.types) && opts.types.length > 0 &&
        !includesValue(opts.types, q.type)) return false;
    if (Array.isArray(opts.skills) && opts.skills.length > 0 &&
        !splitSkills(q.skill).some(function (skill) {
          return includesValue(opts.skills, skill);
        })) return false;
    if (Array.isArray(opts.difficulties) && opts.difficulties.length > 0 &&
        !includesValue(opts.difficulties, q.difficulty)) return false;
    return true;
  });

  // Group by passageId (empty passageId = its own group), keeping
  // first-appearance group order and original order inside each group.
  var groups = [];
  var groupByPassage = {};
  filtered.forEach(function (q) {
    if (q.passageId) {
      if (!groupByPassage[q.passageId]) {
        groupByPassage[q.passageId] = [];
        groups.push(groupByPassage[q.passageId]);
      }
      groupByPassage[q.passageId].push(q);
    } else {
      groups.push([q]);
    }
  });

  var seed = (opts.seed === undefined || opts.seed === null) ? 0 : Number(opts.seed);
  var rng = mulberry32(isFinite(seed) ? seed : 0);

  // Fisher-Yates shuffle of groups only; questions inside a group stay put.
  for (var i = groups.length - 1; i > 0; i--) {
    var j = Math.floor(rng() * (i + 1));
    var tmp = groups[i];
    groups[i] = groups[j];
    groups[j] = tmp;
  }

  var questionIds = [];
  groups.forEach(function (group) {
    if (questionIds.length + group.length > opts.count) return; // skip, try smaller groups
    group.forEach(function (q) { questionIds.push(q.id); });
  });

  return {
    questionIds: questionIds,
    total: questionIds.length,
    shortBy: opts.count - questionIds.length
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { composeExam: composeExam, splitSkills: splitSkills, collectExamSkills: collectExamSkills };
} else if (typeof window !== 'undefined') {
  window.QuizCore = window.QuizCore || {};
  window.QuizCore.splitSkills = splitSkills;
  window.QuizCore.composeExam = composeExam;
}
