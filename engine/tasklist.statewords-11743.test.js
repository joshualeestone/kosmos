'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11743 (feedback: `kosmos task list --every-project --state every` printed most rows "built, held" and at least
 * one "held, built", so text filtered for one order missed the others): a row's state words are printed in one fixed
 * order, the order the help lists the states in (open, built, held, done), whichever group the row is listed under and
 * whichever order the board sent its labels in.
 *
 *   node --test engine/tasklist.statewords-11743.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const tasklist = require('./tasklist');

const AT = new Date(2026, 11, 22, 9, 5).toISOString();
/* One row of a list across every project and state, as the board sends it (group: listGroup's, labels: listLabels'). */
const everyRow = (x) => tasklist.acrossLines({ all: true, listState: 'every', doneCount: 0, tasks: [{ projectId: 'web', number: 4, sentence: 'Fix it',
  whoNames: ['ada'], lastActivityAt: AT, ...x }] }, 'every', { now: Date.parse(AT) }).lines[0];
const oneState = (flag, x) => tasklist.acrossLines({ all: true, listState: tasklist.COMPACT[flag], tasks: [{ projectId: 'web', number: 4, sentence: 'Fix it',
  whoNames: ['ada'], lastActivityAt: AT, ...x }] }, flag, { now: Date.parse(AT) }).lines[0];
const words = (line) => { const m = /#4 {2}([a-z?, ]+?) {2}/.exec(line); return m ? m[1] : null; };

test('CONTROL: the row form this test reads, and a row with one state', () => {
  assert.equal(words(everyRow({ group: 'open', labels: ['open'] })), 'open');
  assert.equal(words(everyRow({ group: 'built', labels: ['built'] })), 'built');
});

test('a task both held and built reads "built, held" under either group, with its labels in either order', () => {
  // A task on hold that is built is listed under held; a built task in a paused project is listed under built.
  for (const group of ['held', 'built']) {
    for (const labels of [['held', 'built'], ['built', 'held']]) {
      assert.equal(words(everyRow({ group, labels })), 'built, held', `group ${group}, labels ${labels.join(',')}`);
    }
  }
});

test('a one-state list prints its own word first and the rest in the fixed order, whatever order they were sent in', () => {
  for (const labels of [['held', 'built'], ['built', 'held']]) {
    assert.equal(words(oneState('built', { labels })), 'built, held', labels.join(','));
    // --blocked lists the held group; its own word is not a state name, so it stays first on every row.
    assert.equal(words(oneState('blocked', { labels })), 'blocked, built', labels.join(','));
  }
});

test('a word that is not a state stays first, and a repeated or unknown label is not printed', () => {
  assert.equal(words(everyRow({ group: 'later', labels: ['held', 'built'] })), '?, built, held');
  assert.equal(words(everyRow({ group: 'held', labels: ['held', 'built', 'built', 'later'] })), 'built, held');
});
