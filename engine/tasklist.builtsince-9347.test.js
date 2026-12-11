'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9347 (feedback: a task marked built showed only that it was built, so a coordinator could not tell a fresh wait
 * from a stale one): a built row in `kosmos task list --built` (one project or --all) says what the mark waits on and
 * since when, from builtAt (the latest mark). A builtAt this computer cannot read prints the row as it did.
 *
 *   node --test engine/tasklist.builtsince-9347.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const tasklist = require('./tasklist');
const { localStamp } = require('./localstamp');

const AT = new Date(2026, 10, 20, 9, 5).toISOString();   // a local 09:05, so any time zone prints the same minute
const MIN = localStamp(Date.parse(AT)).slice(0, 16);
const compact = (x) => tasklist.compactLines({ listState: 'built', tasks: [{ number: 4, sentence: 'Fix it', whoNames: ['ada'], ...x }] }, 'built', 'web').lines[0];
const across = (x) => tasklist.acrossLines({ all: true, listState: 'built', tasks: [{ projectId: 'web', number: 4, sentence: 'Fix it', whoNames: ['ada'], lastActivityAt: AT, ...x }] }, 'built', { now: Date.parse(AT) }).lines[0];

test('the since words come from builtAt, and nothing when it cannot be read', () => {
  assert.equal(MIN, '2026-11-20 09:05', 'CONTROL: the fixture minute is the local one');
  assert.equal(tasklist.builtSinceWords({ builtAt: AT }), ' since ' + MIN);
  for (const bad of [undefined, '', true, 'not a time']) assert.equal(tasklist.builtSinceWords({ builtAt: bad }), '', String(bad));
  assert.equal(tasklist.builtSinceWords(null), '');
});

test('a one-project built row says what it waits on and since when, before whether the person saw it', () => {
  assert.equal(compact({ builtAt: AT }), '#4  built  ada  Fix it  (waits on a review and close since ' + MIN + ')');
  assert.equal(compact({ builtAt: AT, seenByPerson: null }), '#4  built  ada  Fix it  (waits on a review and close since ' + MIN + ')  (not seen by the person since built)');
  assert.equal(compact({ builtAt: AT, builtWaitingOn: 'person' }), '#4  built  ada  Fix it  (waits on the person since ' + MIN + ')');
  assert.equal(compact({ builtAt: AT, builtWaitingOn: 'release' }), '#4  built  ada  Fix it  (waits on a release since ' + MIN + ')');
  // Only the built words: a held flag adds nothing of waitsWords' hold branch.
  assert.equal(compact({ builtAt: AT, onHold: true }), '#4  built  ada  Fix it  (waits on a review and close since ' + MIN + ')');
  // kosmos#9177: a mark that does not name the caller does not cover their part, so it is never said to wait on a review.
  assert.equal(compact({ builtAt: AT, builtForCaller: false }), '#4  built  ada  Fix it');
  // A builtAt this computer cannot read: the row prints as it did before #9347, with no empty brackets.
  assert.equal(compact({ builtAt: 'not a time', seenByPerson: null }), '#4  built  ada  Fix it  (not seen by the person since built)');
});

test('an --all built row carries the same since words in its waits', () => {
  assert.equal(across({ builtAt: AT }), 'web  #4  built  ada  Fix it  (last activity today; waits on a review and close since ' + MIN + ')');
  assert.equal(across({ builtAt: AT, builtWaitingOn: 'release' }), 'web  #4  built  ada  Fix it  (last activity today; waits on a release since ' + MIN + ')');
  // A builtAt this computer cannot read: the --all row still says what it waits on, with no since words.
  assert.equal(across({ builtAt: 'not a time', builtWaitingOn: 'person' }), 'web  #4  built  ada  Fix it  (last activity today; waits on the person)');
});

test('the open and blocked groups never get the built words', () => {
  const open = tasklist.compactLines({ listState: 'open', tasks: [{ number: 4, sentence: 'Fix it', whoNames: ['ada'], builtAt: AT }] }, 'open', 'web').lines[0];
  assert.equal(open, '#4  open  ada  Fix it');
});

/* kosmos#10696 part 3 review 3: a built repeating task's list row and task show say its runs go on. */
test('#10696 part 3: a built repeating row says its runs go on and the next run; task show too; controls: a built one-off', () => {
  const rep = { builtAt: AT, repeat: { every: 'day', at: '09:00' }, repeatWords: 'every day at 9am', repeatNextWords: 'tomorrow at 9am' };
  const row = across(rep);
  assert.match(row, new RegExp('its one-off part is built and waits on a review since ' + MIN + '; its runs go on, next run tomorrow at 9am'), row);
  assert.match(across({ ...rep, builtWaitingOn: 'release' }), /its one-off part is built and waits on a release since /, 'review 4: the wait kind is kept');
  assert.match(across({ builtAt: AT }), /waits on a review and close since /, 'control: a one-off still says close');
  assert.doesNotMatch(across({ builtAt: AT }), /runs go on/, 'control: a one-off row');
  const paused = across({ ...rep, projectPaused: true });
  assert.match(paused, /its project is paused, so no run is due/, 'review 5: paused, no run is promised');
  assert.doesNotMatch(paused, /runs go on/);
  const show = (x) => tasklist.showLines({ tasks: [{ number: 4, sentence: 'Fix it', projectId: 'web', ...x }] }, 4, 'web').lines.join('\n');
  assert.match(show(rep), /built \(its one-off part[^)]*\); its runs go on/);
  assert.doesNotMatch(show({ builtAt: AT }), /runs go on/, 'control: task show of a one-off');
});
