'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9803 item 1: the task page reads a check report made before a delivered file was replaced (engine/tasks.js
 * stamps `replaced: { name, at }`): its line says so, and it is not counted met. A report without the mark reads as
 * before (the control).
 *
 *   node --test web.donewhen-replaced-9803.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = require('./test-support/page');

const RAW = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
const SCRIPT = page.scriptOf(RAW);
// eslint-disable-next-line no-new-func
const fns = new Function(page.liftAll(SCRIPT, ['tkCheckResults', 'tkCheckCount', 'tkReplacedWords'])
  + '\nreturn { tkCheckResults, tkCheckCount, tkReplacedWords };')();

const OLD = { name: 'report.md', at: '2026-12-03T10:00:00.000Z' };
const T = { doneWhen: ['it builds', 'it reads well', 'the numbers add up'], doneWhenResults: [
  { met: true, how: 'ran it', by: 'otto', replaced: OLD },
  { met: true, how: 'read it', by: 'otto' },
  { met: false, how: 'off by one', by: 'otto', replaced: { name: 'x', at: '' } },   // not a mark: no time
] };

test('a report made before the file was replaced keeps its mark and is not counted met', () => {
  const r = fns.tkCheckResults(T);
  assert.deepEqual(r[0].replaced, OLD);
  assert.equal(r[1].replaced, undefined, 'CONTROL: an unmarked report has none');
  assert.equal(r[2].replaced, undefined, 'a mark with no time is not read as one');
  assert.deepEqual(fns.tkCheckCount(T), { total: 3, reported: 3, met: 1, notMet: 1, replaced: 1 });
});

test('its line says it was reported before the file was replaced; CONTROL: an unmarked one adds nothing', () => {
  const r = fns.tkCheckResults(T);
  assert.equal(fns.tkReplacedWords(r[0]), ' (reported before report.md was replaced, so not counted until it is reported again)');
  assert.equal(fns.tkReplacedWords(r[1]), '');
  assert.equal(fns.tkReplacedWords({ ...r[0], replaced: { name: '', at: OLD.at } }), ' (reported before the file was replaced, so not counted until it is reported again)');
});

test('the task page draws those words after the report', () => {
  assert.match(SCRIPT, /' says ' \+ \(r\.met \? 'met' : 'not met'\) \+ ': ' \+ r\.how\s*\+ \(typeof tkReplacedWords === 'function' \? tkReplacedWords\(r\) : ''\)/);
});

test('review 1: the task row counts a replaced report apart, as both CLIs do, never as not met', () => {
  assert.match(SCRIPT, /\(checkCount\.notMet \? ', ' \+ checkCount\.notMet \+ ' reported not met' : ''\)/);
  assert.match(SCRIPT, /\(checkCount\.replaced \? ', ' \+ checkCount\.replaced \+ ' reported before a file was replaced' : ''\)/);
  assert.doesNotMatch(SCRIPT, /checkCount\.reported - checkCount\.met/, 'the old subtraction counted a replaced report as not met');
});
