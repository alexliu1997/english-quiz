'use strict';

function normalizeFill(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.。]+$/, '')
    .trim();
}

function questionError(question, reason) {
  var id = question && question.id !== undefined ? question.id : '(missing id)';
  return new Error('Question ' + id + ': ' + reason);
}

function pointsOf(question) {
  if (question.points === undefined || question.points === null) return 1;
  if (typeof question.points !== 'number' || !isFinite(question.points) || question.points <= 0) {
    throw questionError(question, 'points must be a positive number');
  }
  return question.points;
}

// 句子重組：索引陣列要剛好用到每個字塊一次
function isWordOrder(value, count) {
  return Array.isArray(value) && value.length === count &&
    value.slice().sort(function (a, b) { return a - b; })
      .every(function (v, i) { return v === i; });
}

function validateQuestion(question) {
  if (!question || typeof question !== 'object') {
    throw new Error('Question (missing id): question must be an object');
  }
  if (question.id === undefined || question.id === null || question.id === '') {
    throw questionError(question, 'id is required');
  }
  pointsOf(question);

  if (question.type === 'single') {
    if (!Array.isArray(question.options) || question.options.length === 0) {
      throw questionError(question, 'single question requires a non-empty options array');
    }
    if (!Number.isInteger(question.answer) ||
        question.answer < 0 || question.answer >= question.options.length) {
      throw questionError(question, 'single answer must be an option index within options');
    }
  } else if (question.type === 'fill') {
    if (typeof question.answer !== 'string' || normalizeFill(question.answer) === '') {
      throw questionError(question, 'fill answer must be a non-empty string');
    }
    var accepted = question.answer.split('|').map(normalizeFill);
    if (accepted.some(function (a) { return a === ''; })) {
      throw questionError(question, 'fill answer contains an empty alternative');
    }
  } else if (question.type === 'match') {
    if (!Array.isArray(question.items) || question.items.length === 0) {
      throw questionError(question, 'match question requires a non-empty items array');
    }
    if (!Array.isArray(question.options) || question.options.length === 0) {
      throw questionError(question, 'match question requires a non-empty options array');
    }
    if (!Array.isArray(question.answer) || question.answer.length !== question.items.length) {
      throw questionError(question, 'match answer length must equal items length');
    }
    question.answer.forEach(function (index) {
      if (!Number.isInteger(index) || index < 0 || index >= question.options.length) {
        throw questionError(question, 'match answer must contain option indexes within options');
      }
    });
  } else if (question.type === 'order') {
    if (!Array.isArray(question.options) || question.options.length < 2) {
      throw questionError(question, 'order question requires at least two options');
    }
    if (!isWordOrder(question.answer, question.options.length)) {
      throw questionError(question, 'order answer must use every option index exactly once');
    }
  } else {
    throw questionError(question, 'unknown type ' + JSON.stringify(question.type));
  }
}

function gradeExam(questions, answers) {
  if (!Array.isArray(questions)) throw new Error('questions must be an array');
  if (answers === undefined || answers === null) answers = {};
  if (typeof answers !== 'object' || Array.isArray(answers)) {
    throw new Error('answers must be an object');
  }

  var score = 0;
  var maxScore = 0;
  // compose.js provides the shared parser in Apps Script and browser scripts.
  var parseSkills = typeof module !== 'undefined' && module.exports
    ? require('./compose.js').splitSkills : splitSkills;
  var bySkill = Object.create(null);

  var results = questions.map(function (question) {
    validateQuestion(question);

    var points = pointsOf(question);
    var hasAnswer = Object.prototype.hasOwnProperty.call(answers, question.id);
    var given = hasAnswer ? answers[question.id] : null;
    var earned = 0;
    var max = points;

    if (question.type === 'single') {
      if (given === question.answer) earned = points;
    } else if (question.type === 'fill') {
      if (typeof given === 'string') {
        var normalizedGiven = normalizeFill(given);
        var accepted = question.answer.split('|').map(normalizeFill);
        if (accepted.indexOf(normalizedGiven) !== -1) earned = points;
      }
    } else if (question.type === 'match') {
      max = points * question.items.length;
      if (Array.isArray(given)) {
        question.answer.forEach(function (expectedIndex, i) {
          if (given[i] === expectedIndex) earned += points;
        });
      }
    } else if (question.type === 'order') {
      // 比排出來的字，不比索引：兩塊一樣的字（例如兩個 the）互換也算對
      if (isWordOrder(given, question.options.length) && given.every(function (k, i) {
        return String(question.options[k]) === String(question.options[question.answer[i]]);
      })) earned = points;
    }

    score += earned;
    maxScore += max;

    var skills = parseSkills(question.skill);
    if (!skills.length) skills.push('未分類');
    skills.forEach(function (skill) {
      if (!bySkill[skill]) bySkill[skill] = { earned: 0, max: 0 };
      bySkill[skill].earned += earned;
      bySkill[skill].max += max;
    });

    return {
      id: question.id,
      earned: earned,
      max: max,
      correct: earned === max,
      given: Array.isArray(given) ? given.slice() : given,
      expected: Array.isArray(question.answer) ? question.answer.slice() : question.answer
    };
  });

  return { score: score, maxScore: maxScore, results: results, bySkill: bySkill };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { gradeExam: gradeExam };
} else if (typeof window !== 'undefined') {
  window.QuizCore = window.QuizCore || {};
  window.QuizCore.gradeExam = gradeExam;
}
