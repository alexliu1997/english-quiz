'use strict';
var composeExam = require('./compose.js').composeExam;
function assert(c, m) { if (!c) throw new Error(m); }

function q(id, over) {
  return Object.assign({
    id: id, exam: '會考', type: 'single', stem: '', image: '',
    options: ['a', 'b'], items: [], answer: 0, explanation: '',
    difficulty: 2, skill: '推論', passageId: '', points: 1
  }, over || {});
}
function bank() {
  return [
    q('a1', { passageId: 'p1' }), q('a2', { passageId: 'p1' }), q('a3', { passageId: 'p1' }),
    q('b1', { passageId: 'p2' }), q('b2', { passageId: 'p2' }),
    q('c1'), q('c2'), q('c3'), q('c4')
  ];
}

// 1. passage groups are never split and keep internal order
for (var seed = 0; seed < 20; seed++) {
  var r = composeExam(bank(), { count: 5, seed: seed });
  var ids = r.questionIds;
  var hasA = ['a1', 'a2', 'a3'].filter(function (id) { return ids.indexOf(id) !== -1; });
  var hasB = ['b1', 'b2'].filter(function (id) { return ids.indexOf(id) !== -1; });
  assert(hasA.length === 0 || hasA.length === 3, 'p1 not split, seed ' + seed);
  assert(hasB.length === 0 || hasB.length === 2, 'p2 not split, seed ' + seed);
  if (hasA.length === 3) {
    var i = ids.indexOf('a1');
    assert(ids[i + 1] === 'a2' && ids[i + 2] === 'a3', 'p1 internal order, seed ' + seed);
  }
  assert(r.total <= 5 && r.total === ids.length, 'total within count');
}

// 2. same seed, same input -> identical result
var r1 = composeExam(bank(), { count: 6, seed: 42 });
var r2 = composeExam(bank(), { count: 6, seed: 42 });
assert(JSON.stringify(r1) === JSON.stringify(r2), 'same seed same result');

// 3. shortBy when the bank cannot fill count
r = composeExam([q('x1'), q('x2')], { count: 5, seed: 1 });
assert(r.total === 2 && r.shortBy === 3, 'shortBy from small bank');

// 4. shortBy when remaining groups do not fit (group of 3, count 2)
r = composeExam(bank().slice(0, 3), { count: 2, seed: 1 });
assert(r.total === 0 && r.shortBy === 2, 'oversized group skipped entirely');

// 5. a group that does not fit is skipped, a later smaller group still fits
r = composeExam([
  q('g1', { passageId: 'big' }), q('g2', { passageId: 'big' }), q('g3', { passageId: 'big' }),
  q('s1'), q('s2')
], { count: 2, seed: 7 });
assert(r.total === 2 && r.shortBy === 0, 'smaller groups fill after skip');
assert(r.questionIds.indexOf('g1') === -1, 'big group excluded');

var tagged = [q('multi', { skill: ' 字彙, 主旨、推論，文法 ' }),
  q('similar', { skill: '推論題' }), q('empty', { skill: '' })];
['字彙', '主旨', '推論', '文法'].forEach(function (skill) {
  var result = composeExam(tagged, { skills: ['其他', skill], count: 3 });
  assert(result.questionIds.join() === 'multi', 'exact match on any tag: ' + skill);
});
assert(composeExam(tagged, { skills: [], count: 3 }).total === 3, 'unchecked includes untagged');

// 6. filters: exam + types + skills + difficulties
r = composeExam([
  q('f1', { exam: '學測', type: 'fill', skill: '字彙', difficulty: 3 }),
  q('f2', { exam: '會考', type: 'fill', skill: '字彙', difficulty: 3 }),
  q('f3', { exam: '學測', type: 'single', skill: '字彙', difficulty: 3 }),
  q('f4', { exam: '學測', type: 'fill', skill: '主旨', difficulty: 3 }),
  q('f5', { exam: '學測', type: 'fill', skill: '字彙', difficulty: 1 })
], { exam: '學測', types: ['fill'], skills: ['字彙'], difficulties: [3], count: 10, seed: 3 });
assert(r.total === 1 && r.questionIds[0] === 'f1', 'combined filters');

// 7. missing / empty filter arrays mean no filtering
r = composeExam(bank(), { types: [], skills: [], difficulties: [], count: 9, seed: 5 });
assert(r.total === 9 && r.shortBy === 0, 'empty filters do not filter');
r = composeExam(bank(), { count: 9, seed: 5 });
assert(r.total === 9, 'missing filters do not filter');

// 8. count must be a positive integer
[0, -1, 2.5, '3', undefined].forEach(function (bad) {
  var threw = false;
  try { composeExam(bank(), { count: bad, seed: 1 }); } catch (e) { threw = true; }
  assert(threw, 'invalid count throws: ' + bad);
});

// 9. filtering happens before grouping (filtered-out passage mates do not block)
r = composeExam([
  q('h1', { passageId: 'p9', type: 'single' }),
  q('h2', { passageId: 'p9', type: 'fill' })
], { types: ['fill'], count: 1, seed: 1 });
assert(r.total === 1 && r.questionIds[0] === 'h2', 'filter before grouping');

// 10. no duplicate ids
r = composeExam(bank(), { count: 9, seed: 99 });
assert(new Set(r.questionIds).size === r.questionIds.length, 'no duplicates');

// 11. excludeIds: excluded questions never appear; passage mates that remain stay together
for (var sd = 0; sd < 10; sd++) {
  r = composeExam(bank(), { count: 9, seed: sd, excludeIds: ['a2', 'c1', 'zz'] });
  assert(r.questionIds.indexOf('a2') === -1 && r.questionIds.indexOf('c1') === -1, 'excluded ids removed');
  assert(r.total === 7 && r.shortBy === 2, 'short pool reports shortBy');
  var ia = r.questionIds.indexOf('a1');
  assert(r.questionIds[ia + 1] === 'a3', 'remaining passage mates keep order');
}
r = composeExam(bank(), { count: 3, seed: 1, excludeIds: [] });
assert(r.total === 3, 'empty excludeIds excludes nothing');

console.log('ALL PASS');
