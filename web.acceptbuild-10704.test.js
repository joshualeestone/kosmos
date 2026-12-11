'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10704: after the person accepts a repeating task's build (engine/tasks.js stamps buildAcceptedAt), the task
 * page counts a check report made by then apart, as the engine's gate does (checkCounts), and its line says so. A
 * report made after the accept counts as before (the control), and so does every report on a task never accepted.
 *
 *   node --test web.acceptbuild-10704.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const RAW = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(RAW);
// eslint-disable-next-line no-new-func
const fns = new Function(page.liftAll(SCRIPT, ['tkCheckResults', 'tkCheckCount'])
  + '\nreturn { tkCheckResults, tkCheckCount };')();

const ACC = '2026-12-10T12:00:00.500Z';   // a stamp without milliseconds just before it is before it
const T = { buildAcceptedAt: ACC, doneWhen: ['it builds', 'it reads well', 'the numbers add up'], doneWhenResults: [
  { met: true, how: 'ran it', by: 'otto', at: '2026-12-10T12:00:00Z' },        // before the accept (half a second)
  { met: false, how: 'off by one', by: 'otto' },                                // no time: the accepted build's
  { met: true, how: 'read it', by: 'otto', at: '2026-12-10T13:00:00.000Z' },   // after it
] };

test('a report made by the time of the accept is marked and counted apart; CONTROL: one made after counts', () => {
  const r = fns.tkCheckResults(T);
  assert.equal(r[0].beforeAccept, true);
  assert.equal(r[1].beforeAccept, true, 'a report with no time is the accepted build\'s');
  assert.equal(r[2].beforeAccept, undefined);
  assert.deepEqual(fns.tkCheckCount(T), { total: 3, reported: 3, met: 1, notMet: 0, replaced: 0, accepted: 2 });
});

test('CONTROL: a task never accepted counts as before, with no accepted field', () => {
  const { buildAcceptedAt: _a, ...never } = T;
  assert.deepEqual(fns.tkCheckCount(never), { total: 3, reported: 3, met: 2, notMet: 1, replaced: 0 });
});

test('the row and the check line say so', () => {
  assert.match(SCRIPT, /\(checkCount\.accepted \? ', ' \+ checkCount\.accepted \+ ' reported before the build was accepted' : ''\)/);
  assert.match(SCRIPT, /\(r\.beforeAccept && !r\.replaced \? ' \(reported before the build was accepted, so not counted until it is reported again\)' : ''\)/);
});
