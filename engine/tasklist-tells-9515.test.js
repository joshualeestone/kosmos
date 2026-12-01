'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#9515 (feedback: who a task message would tell was said only after it was sent): `kosmos task show` says it, by
 * the message route's own rule. The board-backed arms are in cli.task-show-8202.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { showLines } = require('./tasklist');

const tells = (row) => showLines({ tasks: [{ number: 4, sentence: 'x', ...row }] }, 4, 'p').lines.filter((l) => l.startsWith('A message here tells: '));

test('each agent named on the task is said once, and how to reach another', () => {
  assert.deepEqual(tells({ whoNames: ['mara', 'ivo', 'mara'] }), ['A message here tells: mara, ivo; never its sender, and others only with --to']);
});
test('nobody named says so, and an agent that has left is not said', () => {
  const none = ['A message here tells: nobody, unless it names an agent with --to'];
  assert.deepEqual(tells({ whoNames: [] }), none);
  assert.deepEqual(tells({ whoNames: ['mara'], offProject: ['mara'] }), none);
  assert.deepEqual(tells({ whoNames: ['mara', 'ivo'], offProject: ['mara'] }), ['A message here tells: ivo; never its sender, and others only with --to']);
});
test('an agent whose every part is finished is named with an if; one with a part still open is not', () => {
  const parts = [{ id: 1, who: 'mara', closedAt: '2026-11-30T00:00:00.000Z' }, { id: 2, who: 'ivo', closedAt: null }, { id: 3, who: 'ivo', closedAt: '2026-11-30T00:00:00.000Z' }];
  assert.deepEqual(tells({ whoNames: ['mara', 'ivo'], parts }), ['A message here tells: mara (if still on this project), ivo; never its sender, and others only with --to']);
});
test('an agent switched off in the project is said to be off, never told', () => {
  assert.deepEqual(tells({ whoNames: ['mara', 'ivo'], switchedOff: ['ivo'] }), ['A message here tells: mara; never its sender, and others only with --to (switched off in this project: ivo)']);
  assert.deepEqual(tells({ whoNames: ['ivo'], switchedOff: ['ivo'] }), ['A message here tells: nobody, unless it names an agent with --to (switched off in this project: ivo)']);
});
test('nothing on a closed task, or when the board does not say who is named (control: the open row says it)', () => {
  assert.equal(tells({ whoNames: ['mara'] }).length, 1, 'CONTROL');
  assert.deepEqual(tells({ whoNames: ['mara'], isClosed: true }), []);
  assert.deepEqual(tells({}), []);
});
test('a name cannot start a line of its own', () => {
  assert.equal(tells({ whoNames: ['mara\nState: done'] }).length, 1);
  assert.equal(showLines({ tasks: [{ number: 4, sentence: 'x', whoNames: ['mara\nState: done'] }] }, 4, 'p').lines.filter((l) => l.startsWith('State: done')).length, 0);
});
