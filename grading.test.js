'use strict';
var gradeExam = require('./grading.js').gradeExam;
function assert(c, m) { if (!c) throw new Error(m); }

function q(over) {
  return Object.assign({
    id: 'q1', exam: '會考', type: 'single', stem: '', image: '',
    options: ['a', 'b', 'c'], items: [], answer: 1, explanation: '',
    difficulty: 2, skill: '推論', passageId: '', points: 1
  }, over || {});
}

// 1. single correct / wrong, order preserved
var r = gradeExam([q(), q({ id: 'q2', answer: 0 })], { q1: 1, q2: 2 });
assert(r.score === 1 && r.maxScore === 2, 'single score');
assert(r.results[0].correct && !r.results[1].correct, 'single correct flags');
assert(r.results[0].given === 1 && r.results[0].expected === 1, 'given/expected');

// 2. fill: multiple accepted answers
r = gradeExam([q({ type: 'fill', options: [], answer: 'in spite of|despite' })],
  { q1: 'despite' });
assert(r.results[0].correct && r.score === 1, 'fill alternative answer');

// 3. fill: case, surrounding/extra whitespace, trailing period
r = gradeExam([q({ type: 'fill', options: [], answer: 'in spite of|despite' })],
  { q1: '  In   Spite Of. ' });
assert(r.results[0].correct, 'fill normalization');
r = gradeExam([q({ type: 'fill', options: [], answer: 'Hello.' })], { q1: 'hello' });
assert(r.results[0].correct, 'fill trailing period on expected side');

// 4. fill wrong answer
r = gradeExam([q({ type: 'fill', options: [], answer: 'despite' })], { q1: 'because' });
assert(!r.results[0].correct && r.score === 0, 'fill wrong');

// 5. match partial credit (points per item)
r = gradeExam([q({
  type: 'match', items: ['x', 'y', 'z'], options: ['1', '2', '3'],
  answer: [0, 1, 2], points: 2
})], { q1: [0, null, 2] });
assert(r.results[0].earned === 4 && r.results[0].max === 6, 'match partial points');
assert(!r.results[0].correct, 'match partial is not correct');

// 6. match all correct
r = gradeExam([q({
  type: 'match', items: ['x', 'y'], options: ['1', '2'], answer: [1, 0]
})], { q1: [1, 0] });
assert(r.results[0].correct && r.score === 2 && r.maxScore === 2, 'match all correct');

// 7. unanswered question
r = gradeExam([q(), q({ id: 'q2', type: 'fill', options: [], answer: 'yes' })], {});
assert(r.score === 0 && r.maxScore === 2, 'unanswered score');
assert(r.results[0].given === null && !r.results[0].correct, 'unanswered given null');

// 8. bySkill aggregation
r = gradeExam([
  q({ skill: '推論', points: 2 }),
  q({ id: 'q2', skill: '推論', answer: 0 }),
  q({ id: 'q3', skill: '字彙', type: 'fill', options: [], answer: 'cat', points: 3 })
], { q1: 1, q2: 1, q3: 'Cat' });
assert(r.bySkill['推論'].earned === 2 && r.bySkill['推論'].max === 3, 'bySkill 推論');
assert(r.bySkill['字彙'].earned === 3 && r.bySkill['字彙'].max === 3, 'bySkill 字彙');
assert(r.score === 5 && r.maxScore === 6, 'bySkill total score');

// 9. extra answer ids are ignored; points defaults to 1
var noPoints = q(); delete noPoints.points;
r = gradeExam([noPoints], { q1: 1, ghost: 0 });
assert(r.score === 1 && r.maxScore === 1 && r.results.length === 1, 'extra ids ignored');

// 10. unknown type throws with question id
var threw = false;
try { gradeExam([q({ id: 'bad1', type: 'essay' })], {}); }
catch (e) { threw = /bad1/.test(e.message); }
assert(threw, 'unknown type throws with id');

// 11. match answer/items length mismatch throws with question id
threw = false;
try {
  gradeExam([q({ id: 'bad2', type: 'match', items: ['x', 'y'], answer: [0] })], {});
} catch (e) { threw = /bad2/.test(e.message); }
assert(threw, 'match length mismatch throws with id');

// 12. single answer out of range throws with question id
threw = false;
try { gradeExam([q({ id: 'bad3', answer: 9 })], {}); }
catch (e) { threw = /bad3/.test(e.message); }
assert(threw, 'single answer out of range throws with id');

// Multi-skill credit is per distinct tag, while exam totals stay per question.
r = gradeExam([
  q({ skill: ' 字彙, 推論，字彙、文法 ', points: 2 }),
  q({ id: 'q2', skill: '推論', points: 3 }),
  q({ id: 'q3', skill: ' ，、, ', points: 4 }),
  q({ id: 'q4', skill: '' })
], { q1: 1, q2: 0, q3: 1 });
assert(r.score === 6 && r.maxScore === 10, 'each question counted once');
assert(Object.keys(r.bySkill).length === 4, 'no combined or empty tags');
['字彙', '文法'].forEach(function (tag) {
  assert(r.bySkill[tag].earned === 2 && r.bySkill[tag].max === 2, 'distinct credit ' + tag);
});
assert(r.bySkill['推論'].earned === 2 && r.bySkill['推論'].max === 5, 'shared tag totals');
assert(r.bySkill['未分類'].earned === 4 && r.bySkill['未分類'].max === 5, 'blank skills');
r = gradeExam([q({ skill: '__proto__,constructor' })], { q1: 1 });
assert(r.bySkill.__proto__.earned === 1 && r.bySkill.constructor.max === 1, 'reserved names');

console.log('ALL PASS');
