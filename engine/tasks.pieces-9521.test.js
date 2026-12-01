'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9521: one create makes a task and its pieces, in one write: all of them or none.
 *
 *   node --test engine/tasks.pieces-9521.test.js
 */
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pieces-data-'));
process.env.AGENT_WORKFORCE_PROJECTS = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-pieces-proj-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const projects = require('../engine/projects');
const tasks = require('../engine/tasks');
const taskchat = require('../engine/taskchat');

const fresh = () => projects.create({ name: 'Pieces ' + Math.random().toString(36).slice(2) }).id;
const stored = (id) => projects.readAll().find((p) => p.id === id);
const FIVE = ['Frame', 'Roof', 'Doors', 'Paint', 'Garden'];

test('#9521: a parent and five pieces are made in one ask, numbered in order, each under the parent', () => {
  const id = fresh();
  tasks.create(id, { sentence: 'Before' }, null);
  const made = tasks.create(id, { sentence: 'Build the house', pieces: FIVE }, null);
  assert.equal(made.number, 2);
  assert.deepEqual(made.pieces.map((x) => x.number), [3, 4, 5, 6, 7]);
  const p = stored(id);
  assert.equal(p.taskCounter, 7);
  assert.deepEqual(p.tasks.slice(2).map((t) => [t.sentence, t.parent, t.who]), FIVE.map((s) => [s, 2, null]));
  assert.equal(p.tasks[1].parent, null);
  assert.deepEqual(tasks.subtaskProgress ? tasks.allTasks().find((t) => t.projectId === id && t.number === 2).subtasks.total : 5, 5);
  assert.equal(tasks.create(id, { sentence: 'After' }, null).number, 8, 'the next task takes the number after the pieces');
});

test('#9521: a bad title anywhere refuses the whole ask, and nothing is written', () => {
  const id = fresh();
  tasks.create(id, { sentence: 'Before' }, null);
  const before = JSON.stringify(stored(id));
  const LONG = 'x'.repeat(tasks.SENTENCE_MAX + tasks.DETAIL_MAX + 10);
  for (const pieces of [['fine', LONG], [LONG], 'not a list', ['a', 5], [''], ['  ', '\t'], Array.from({ length: tasks.PIECES_MAX + 1 }, (_, i) => 'piece ' + i)]) {
    assert.throws(() => tasks.create(id, { sentence: 'Parent', pieces }, null), /piece|title|list|list of pieces|at once/, JSON.stringify(pieces).slice(0, 60));
    assert.equal(JSON.stringify(stored(id)), before, 'something was written by a refused ask');
  }
  assert.equal(tasks.create(id, { sentence: 'Parent', pieces: Array.from({ length: tasks.PIECES_MAX }, (_, i) => 'piece ' + i) }, null).pieces.length, tasks.PIECES_MAX);
});

test('#9521: a webhook task is made without pieces, and says so', () => {
  const id = fresh();
  assert.throws(() => tasks.create(id, { sentence: 'Hook', pieces: ['a'], made: { via: 'webhook', by: 'w' } }, null), /webhook adds is made without pieces/);
  assert.equal((stored(id).tasks || []).length, 0);
});

test('#9521: blank lines are no piece, and a long title becomes a detail as it does for one task', () => {
  const id = fresh();
  const made = tasks.create(id, { sentence: 'Parent', pieces: ['one', '', '  ', 'two', 'y'.repeat(tasks.SENTENCE_MAX + 5)] }, null);
  assert.deepEqual(made.pieces.map((x) => x.sentence.length > 0), [true, true, true]);
  assert.equal(made.pieces[0].sentence, 'one');
  assert.ok(made.pieces[2].detail && made.pieces[2].sentence.length <= tasks.SENTENCE_MAX);
});

test('#9521: a piece of a piece: the parent may itself be under another task', () => {
  const id = fresh();
  const top = tasks.create(id, { sentence: 'Top' }, null);
  const mid = tasks.create(id, { sentence: 'Mid', parent: top.number, pieces: ['a', 'b'] }, null);
  assert.equal(mid.parent, top.number);
  assert.deepEqual(mid.pieces.map((x) => x.parent), [mid.number, mid.number]);
});

test('#9521: each piece has its own created entry, and goes to whoever the parent does', () => {
  const id = fresh();
  projects.mutate(id, (p) => ({ ...p, agents: ['april'] }));
  const made = tasks.create(id, { sentence: 'P', who: 'april', pieces: ['a', 'b'] }, null);   // no roster to check against: who is stored, whoSeen is null
  assert.equal(made.who, 'april');
  assert.deepEqual(stored(id).tasks.map((t) => t.who), ['april', 'april', 'april']);
  for (const x of made.pieces) {
    const c = taskchat.read(id, x.number);
    const e = (Array.isArray(c) ? c : c.entries || []).find((y) => y.kind === 'created');
    assert.ok(e, 'no created entry for piece ' + x.number);
    assert.equal(e.parent, made.number);
    assert.equal(e.who, 'april');
  }
});

test('#9521: no pieces asked for is exactly one task, as before; and the stored task does not carry the list', () => {
  const id = fresh();
  const made = tasks.create(id, { sentence: 'Alone' }, null);
  assert.deepEqual(made.pieces, []);
  assert.equal(stored(id).tasks.length, 1);
  assert.equal(JSON.stringify(made).includes('pieces'), false);
  const two = tasks.create(id, { sentence: 'P', pieces: ['a'] }, null);
  assert.equal(JSON.stringify(stored(id)).includes('"pieces"'), false);
  assert.equal(two.pieces.length, 1);
});
