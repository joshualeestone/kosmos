'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#11880 (feedback 12-26: tasks sat built for weeks with their checks never reported and nobody having looked, and
 * an agent found them by comparing build dates by eye): a built row on the task list says "M of T checks not reported in
 * N days" when the mark covers the reader, is 14 days old or more, has checks the board counts as unreported
 * (builtChecks, from tasks.checkCounts), and the person has not seen the task since it was built. A control built today,
 * or with every check reported, or seen, prints as before.
 *
 *   node --test engine/tasklist.builtage-11880.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const tasklist = require('./tasklist');
const tasks = require('./tasks');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-26T18:00:00Z');
const ago = (d) => new Date(NOW - d * DAY).toISOString();
// The row the board sends on the built list: built 20 days ago, unseen, 1 of 3 checks reported.
const ROW = { number: 4, sentence: 'Fix it', whoNames: ['ada'], builtAt: ago(20), seenByPerson: null, builtChecks: { total: 3, reported: 1, met: 1 } };
const phrase = (x) => tasklist.staleBuiltPhrase({ ...ROW, ...x }, NOW);

test('the phrase: unreported checks and the age, only past the threshold, with every control', () => {
  assert.equal(phrase({}), '2 of 3 checks not reported in 20 days');
  assert.equal(phrase({ builtChecks: { total: 1, reported: 0, met: 0 } }), '1 of 1 check not reported in 20 days');
  assert.equal(tasklist.STALE_BUILT_DAYS, 14);
  assert.equal(phrase({ builtAt: ago(14) }), '2 of 3 checks not reported in 14 days', 'the threshold day counts');
  // Controls, each one condition away from the row above.
  assert.equal(phrase({ builtAt: ago(0) }), null, 'built today: nothing extra');
  assert.equal(phrase({ builtAt: new Date(NOW - 14 * DAY + 60000).toISOString() }), null, 'a minute short of 14 days');
  assert.equal(phrase({ builtChecks: { total: 3, reported: 3, met: 2 } }), null, 'every check reported (one not met): reported');
  assert.equal(phrase({ builtChecks: null }), null, 'no checks on the task');
  assert.equal(phrase({ builtChecks: { total: 0, reported: 0, met: 0 } }), null);
  assert.equal(phrase({ builtChecks: undefined }), null, 'an older board sends no count');
  assert.equal(phrase({ seenByPerson: ago(1) }), null, 'seen by the person since built');
  assert.equal(phrase({ seenByPerson: ago(30) }), '2 of 3 checks not reported in 20 days', 'a look BEFORE the build is not a look at it');
  assert.equal(phrase({ builtByPerson: true }), null, 'the person marked it built');
  assert.equal(phrase({ builtForCaller: false }), null, 'the mark does not cover the reader');
  const noSeen = { ...ROW }; delete noSeen.seenByPerson;
  assert.equal(tasklist.staleBuiltPhrase(noSeen, NOW), null, 'no seenByPerson field: nothing (an older board)');
  for (const bad of [undefined, '', 'not a time']) assert.equal(phrase({ builtAt: bad }), null, String(bad));
  for (const c of [{ total: '3', reported: 1 }, { total: 3, reported: -1 }, { total: 3, reported: 4 }, { total: 2.5, reported: 1 }]) assert.equal(phrase({ builtChecks: c }), null, JSON.stringify(c));
  assert.equal(tasklist.staleBuiltPhrase(null, NOW), null);
});

test('the plain list tag (both CLIs print builtTag) carries it after "not seen by the person"', () => {
  const now = Date.now();
  const row = { ...ROW, builtAt: new Date(now - 20 * DAY).toISOString() };
  const tag = tasklist.builtTag(row);
  assert.match(tag, /^\[built since .+, not seen by the person, 2 of 3 checks not reported in 20 days\] $/);
  assert.match(tasklist.builtTag({ ...row, builtAt: new Date(now).toISOString() }), /^\[built since .+, not seen by the person\] $/, 'CONTROL: built today');
  assert.match(tasklist.builtTag({ ...row, builtChecks: { total: 3, reported: 3, met: 3 } }), /, not seen by the person\] $/, 'CONTROL: all reported');
});

test('a --built row and an --all built row say it inside the seen bracket; controls print as before', () => {
  const now = Date.now();
  const x = { ...ROW, builtAt: new Date(now - 20 * DAY).toISOString() };
  const compact = (r) => tasklist.compactLines({ listState: 'built', tasks: [r] }, 'built', 'web').lines[0];
  // Inside the seen bracket, never a bracket of its own (a title could print that unquoted, #9203).
  assert.match(compact(x), /  \(not seen by the person since built; 2 of 3 checks not reported in 20 days\)$/);
  assert.doesNotMatch(compact({ ...x, builtAt: new Date(now).toISOString() }), /not reported/, 'CONTROL: built today');
  const across = (r) => tasklist.acrossLines({ all: true, listState: 'built', tasks: [{ projectId: 'web', lastActivityAt: r.builtAt, ...r }] }, 'built', { now }).lines[0];
  assert.match(across(x), /\(not seen by the person since built; 2 of 3 checks not reported in 20 days\)/);
  assert.doesNotMatch(across({ ...x, seenByPerson: new Date(now).toISOString() }), /not reported/, 'CONTROL: seen since built');
});

test('the count the board sends is tasks.checkCounts: unreported is "no report", not "not met"', () => {
  const t = { doneWhen: ['a', 'b', 'c'], doneWhenResults: [{ met: true, how: 'ran it' }, { met: false, how: 'did not pass' }, null] };
  assert.deepEqual(tasks.checkCounts(t), { total: 3, reported: 2, met: 1 });
  assert.equal(tasklist.staleBuiltPhrase({ ...ROW, builtChecks: tasks.checkCounts(t) }, NOW), '1 of 3 checks not reported in 20 days');
});

test('server.js sends builtChecks from tasks.checkCounts on the rows that carry seenByPerson', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const at = src.indexOf('const seenOf = (t) => {');
  assert.notEqual(at, -1, 'the list route keeps its seenOf');
  const body = src.slice(at, src.indexOf('\n      };', at));
  assert.match(body, /builtChecks = typeof t\.builtAt === 'string' && t\.builtAt \? tasks\.checkCounts\(t\) : null/);
  assert.match(body, /Object\.assign\(\{\}, t, \{ seenByPerson: at, builtChecks \}\)/);
});
