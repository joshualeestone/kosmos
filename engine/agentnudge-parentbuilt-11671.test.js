'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* kosmos#11671 (feedback 12-18 to 12-21): the idle nudge about a parent task says who built its subtasks, and, when a
   colleague did and the task itself carries no mark, that a mark on a subtask is not the reader's part of the task.
   Pure: openParts and nudgeText on fixture projects, nothing read from or written to a data folder. */
const test = require('node:test');
const assert = require('node:assert/strict');
const nudge = require('./agentnudge');

const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
const COVERS = 'A mark on a subtask covers that subtask only, so your own part of this task is still open.';
const parts2 = [{ id: 1, who: 'ann', sentence: 'Ship the release', createdAt: ago(200) }, { id: 2, who: 'bo', sentence: 'Ship the release', createdAt: ago(200) }];
const parent = (o = {}) => ({ number: 1, sentence: 'Ship the release', createdAt: ago(200), parts: parts2, ...o });
const sub = (n, o = {}) => ({ number: n, sentence: 'piece ' + n, parent: 1, createdAt: ago(150), ...o });
const built = (who) => ({ builtAt: ago(100), builtBy: who, builtWho: [who] });
function lineFor(ts, session = 'ann') {
  const parts = nudge.openParts(session, [{ id: 'web', name: 'Web', agents: ['ann', 'bo', 'cy'], tasks: ts }]);
  const p = parts.find((x) => x.n === 1);
  assert.ok(p, 'fixture: ' + session + ' was not nudged about the parent');
  const t = nudge.nudgeText(p);
  return t.slice(0, t.indexOf(' Pick it up'));
}

test('a parent whose subtask a colleague built says by whom, and that it does not cover the reader\'s part', () => {
  const t = lineFor([parent(), sub(2, { who: 'bo', ...built('bo') })]);
  assert.ok(t.includes('Every subtask under it is closed or built (1 is built by bo, waiting for the person to check and close it), and another part of it'), t);
  assert.ok(t.includes(COVERS), t);
  assert.ok(t.includes('so it is not yours alone to mark built'), 'the shared-parent arm lost its words: ' + t);
});

test('by you, by you and a colleague, and more than three names', () => {
  const mine = lineFor([parent(), sub(2, { who: 'ann', ...built('ann') })]);
  assert.ok(mine.includes('(1 is built by you, waiting'), mine);
  assert.ok(!mine.includes(COVERS), 'the reader\'s own mark was described as a colleague\'s: ' + mine);
  const both = lineFor([parent(), sub(2, { who: 'ann', ...built('ann') }), sub(3, { who: 'bo', ...built('bo') })]);
  assert.ok(both.includes('(2 are built by you and bo, waiting'), both);
  assert.ok(both.includes(COVERS), both);
  const many = ['bo', 'cy', 'di', 'ed', 'fa'].map((w, i) => sub(2 + i, { who: w, ...built(w) }));
  const t = lineFor([parent()].concat(many));
  assert.ok(t.includes('(5 are built by bo, cy, di and 2 more, waiting'), t);
});

test('with some subtasks not finished, the by-whom and the coverage sentence are said too', () => {
  const t = lineFor([parent(), sub(2, { who: 'bo', ...built('bo') }), sub(3, { who: 'bo' })]);
  assert.ok(t.includes(' 1 of its 2 subtasks is built by bo, waiting for the person; 1 is not finished. ' + COVERS), t);
});

test('the task\'s own mark line says what a mark covers, so the subtask sentence is not repeated', () => {
  const t = lineFor([parent(built('bo')), sub(2, { who: 'bo', ...built('bo') })]);
  assert.ok(t.includes('(1 is built by bo, waiting'), t);
  assert.ok(t.includes('It is already marked built by bo'), 'fixture: the mark line is missing: ' + t);
  assert.ok(!t.includes(COVERS), t);
});

test('an unnamed mark names nobody; CONTROL: a parent with no built subtask is as before', () => {
  const t = lineFor([parent(), sub(2, { who: 'bo', builtAt: ago(100) })]);
  assert.ok(t.includes('(1 is built, waiting for the person to check and close it)'), t);
  assert.ok(!t.includes(COVERS), t);
  const plain = lineFor([parent(), sub(2, { who: 'bo' })]);
  assert.ok(!/subtask/.test(plain), 'a parent with nothing built or held got a subtask line: ' + plain);
});

test('a named mark beside an unnamed one says by nobody, since the count would claim too much', () => {
  const t = lineFor([parent(), sub(2, { who: 'bo', ...built('bo') }), sub(3, { who: 'ann', builtAt: ago(100) })]);
  assert.ok(t.includes('(2 are built, waiting for the person to check and close them)'), t);
  assert.ok(t.includes(COVERS), 'bo built one, so the reader still needs telling: ' + t);
});

test('builtBy alone names the builder; one mark naming two holders names both', () => {
  const t = lineFor([parent(), sub(2, { who: 'bo', builtAt: ago(100), builtBy: 'bo' })]);
  assert.ok(t.includes('(1 is built by bo, waiting'), t);
  const two = lineFor([parent(), sub(2, { who: 'bo', builtAt: ago(100), builtBy: 'bo', builtWho: ['ann', 'bo'] })]);
  assert.ok(two.includes('(1 is built by you and bo, waiting'), two);
});

test('the sole holder of the parent is told its own part is open, without the coverage sentence', () => {
  const solo = [{ id: 1, who: 'ann', sentence: 'Ship the release', createdAt: ago(200) }];
  const t = lineFor([parent({ parts: solo }), sub(2, { who: 'bo', ...built('bo') })]);
  assert.ok(t.includes('(1 is built by bo, waiting'), t);
  assert.ok(t.includes('so when your own part of it is done'), 'fixture: not the sole-holder arm: ' + t);
  assert.ok(!t.includes(COVERS), t);
});

test('the sole holder with a subtask still unfinished is told what a colleague\'s mark covers', () => {
  const solo = [{ id: 1, who: 'ann', sentence: 'Ship the release', createdAt: ago(200) }];
  const t = lineFor([parent({ parts: solo }), sub(2, { who: 'bo', ...built('bo') }), sub(3, { who: 'ann' })]);
  assert.ok(t.includes(' 1 of its 2 subtasks is built by bo, waiting for the person; 1 is not finished. ' + COVERS), t);
});

test('a subtask the person marked after an agent did is not said to be built by that agent', () => {
  const t = lineFor([parent(), sub(2, { who: 'bo', builtAt: ago(100), builtBy: null, builtWho: ['bo'], builtByPerson: true, builtFreesAll: true })]);
  assert.ok(t.includes('(1 is built, waiting for the person to check and close it)'), t);
  // CONTROL: the same subtask with only bo's mark names bo.
  const c = lineFor([parent(), sub(2, { who: 'bo', ...built('bo') })]);
  assert.ok(c.includes('(1 is built by bo, waiting'), c);
});

test('an unnamed mark made after a colleague\'s is not said to be the colleague\'s', () => {
  const t = lineFor([parent(), sub(2, { who: 'bo', builtAt: ago(100), builtBy: null, builtWho: ['bo'] })]);
  assert.ok(t.includes('(1 is built, waiting for the person to check and close it)'), t);
});
