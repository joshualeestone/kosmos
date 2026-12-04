'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #553: the update overlay decides what is true through one pure function,
 * and every branch is driven here. The rule under test: "it failed" is only
 * ever the installer's own word (a non-zero exit on THIS press's attempt,
 * matched by start stamp); a slow swap is "taking longer"; the board coming
 * back changed is done; coming back unchanged after going away is
 * did-not-take; the deadline settles rather than spins.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');

const raw = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
const script = raw.match(/<script>([\s\S]*?)<\/script>/)[1];
const start = script.indexOf('function updateVerdict(');
assert.ok(start > -1, 'updateVerdict vanished from the page');
let depth = 0; let end = -1;
for (let k = script.indexOf('{', start); k < script.length; k += 1) {
  if (script[k] === '{') depth += 1;
  else if (script[k] === '}') { depth -= 1; if (depth === 0) { end = k + 1; break; } }
}
// eslint-disable-next-line no-new-func
const updateVerdict = new Function(script.slice(start, end) + '\nreturn updateVerdict;')();

const MIN = 60 * 1000;
const base = { elapsedMs: 10 * 1000, reached: true, before: '0.5.12', now: '0.5.12', attempt: null, myStart: '2026-08-24T16:00:00.000Z', bootBefore: 'boot-A', bootNow: 'boot-A' };
const v = (over) => updateVerdict({ ...base, ...over });

test('while the board still answers the old version early on, the overlay waits', () => {
  assert.equal(v({}), 'waiting');
});

test('the board coming back on a NEW version is done, whether or not the reboot was seen', () => {
  assert.equal(v({ now: '0.5.13' }), 'done');
  assert.equal(v({ now: '0.5.13', bootNow: 'boot-B' }), 'done');
});

test('the installer\'s own non-zero exit on THIS press is failed, and an old failure is not', () => {
  const failed = { startedAt: base.myStart, endedAt: '2026-08-24T16:00:09.000Z', code: 1, log: '/x/logs/install.log' };
  assert.equal(v({ attempt: failed }), 'failed');
  /* The same failure record from a PREVIOUS press must not fail this one:
     matched by exact start stamp, never by clocks. */
  assert.equal(v({ attempt: { ...failed, startedAt: '2026-08-24T15:00:00.000Z' } }), 'waiting');
  /* And a record that has not ended is not a verdict. */
  assert.equal(v({ attempt: { ...failed, endedAt: null, code: null } }), 'waiting');
  /* A zero exit is not a failure either (nothing to install is not a fault). */
  assert.equal(v({ attempt: { ...failed, code: 0 } }), 'waiting');
});

test('a NEW boot identity on the SAME version is did-not-take; a fetch hiccup alone never is', () => {
  assert.equal(v({ bootNow: 'boot-B', now: '0.5.12' }), 'did-not-take');
  /* The page's own network trouble is not evidence about the installer:
     an unreached tick with the boot identity unknown stays waiting. */
  assert.equal(v({ reached: false, now: null, bootNow: null }), 'waiting');
  /* And a reached tick from the SAME boot on the same version is just
     the old board still up: waiting, not a verdict. */
  assert.equal(v({ bootNow: 'boot-A', now: '0.5.12' }), 'waiting');
});

test('ninety seconds with the same board still answering is slow; three minutes is the deadline either way', () => {
  assert.equal(v({ elapsedMs: 91 * 1000 }), 'slow');
  assert.equal(v({ elapsedMs: 91 * 1000, reached: false, now: null, bootNow: null }), 'waiting',
    'a board that is not answering may be mid-swap; slow is for one that never left');
  assert.equal(v({ elapsedMs: 3 * MIN + 1 }), 'deadline');
  assert.equal(v({ elapsedMs: 3 * MIN + 1, reached: false, now: null, bootNow: null }), 'deadline');
});

test('failed outranks everything, including a version that looks changed', () => {
  const failed = { startedAt: base.myStart, endedAt: '2026-08-24T16:00:09.000Z', code: 2, log: null };
  assert.equal(v({ attempt: failed, now: '0.5.13' }), 'failed');
});

test('#9881: an end with no exit code and the board back on another version is cut-off, not failed or done', () => {
  const noCode = { startedAt: base.myStart, endedAt: '2026-08-24T16:00:09.000Z', code: null, log: null };
  assert.equal(v({ attempt: noCode, now: '0.5.13' }), 'cut-off');
  assert.equal(v({ attempt: noCode, now: '0.5.13', bootNow: 'boot-B' }), 'cut-off');
  // Controls: no exit code and nothing changed is still failed; a board not reached keeps the record.
  assert.equal(v({ attempt: noCode }), 'failed');
  assert.equal(v({ attempt: noCode, reached: false, now: null }), 'failed');
  // Another press's no-code record decides nothing for this one.
  assert.equal(v({ attempt: { ...noCode, startedAt: '2026-08-24T15:00:00.000Z' } }), 'waiting');
});

test('#9881: the cut-off sentence names the version running now and the notes, and says nothing failed to start', () => {
  const page = require('./test-support/page');
  const SCRIPT = page.scriptOf(raw);
  // eslint-disable-next-line no-new-func
  const updateSettleText = new Function(page.liftAll(SCRIPT, [...page.PLATFORM_COPY_FNS, 'esc', 'updateRefusedText', 'updateSettleText'])
    + '\nreturn updateSettleText;')();
  const text = updateSettleText('cut-off', '0.8.45', { code: null }, '/home/k/logs/install.log', 'linux', false);
  assert.match(text, /^<b>Kosmos is on 0\.8\.45 now, but the update stopped before it finished\.<\/b>/);
  assert.match(text, /last steps may not have run/);
  assert.match(text, /<code>\/home\/k\/logs\/install\.log<\/code>/);
  assert.doesNotMatch(text, /did not take|could not be started|still on/);
  // Control: the failed arm for the same record still says what it said.
  assert.match(updateSettleText('failed', '0.8.45', { code: null }, null, 'linux', false), /could not be started/);
  // A rollback or a Windows board never reads the update-only cut-off sentence; each keeps its own failed wording.
  assert.equal(updateSettleText('cut-off', '0.8.45', { code: null }, null, 'linux', true), updateSettleText('failed', '0.8.45', { code: null }, null, 'linux', true));
  assert.equal(updateSettleText('cut-off', '0.8.45', { code: null }, null, 'win32', false), updateSettleText('failed', '0.8.45', { code: null }, null, 'win32', false));
  assert.doesNotMatch(updateSettleText('cut-off', '0.8.45', { code: null }, null, 'win32', false), /stopped before it finished/);
});
