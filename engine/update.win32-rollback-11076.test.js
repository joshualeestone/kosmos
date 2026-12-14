'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * kosmos#11076: the rollback press is answered with the rollback's first real word. Homer's box (0.8.60, 12-14): after
 * update, rollback, update, the helper refused (journal finished, outcome not-started, "previous-0.8.60 is already
 * there") while POST /api/update/rollback had already answered { ok: true, rollingBackTo }. beginRollback now resolves
 * with { ok: false, because } for a refusal by the preparation or by the helper, and { ok: true } once the helper is
 * past `staged` or has said nothing within the wait.
 *
 * Every edge is seamed (the rollback entrypoint and the journal read), so this runs on any OS.
 *
 *   node --test engine/update.win32-rollback-11076.test.js
 */

process.env.AGENT_WORKFORCE_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-win32rb11076-'));

const update = require('./update');

const BUNDLE = 'C:\\Users\\someone\\Kosmos';
const PREV = '0.8.59';
const HOMERS_BECAUSE = 'C:\\Users\\someone\\Kosmos\\.kosmos-update\\previous-0.8.60 is already there';

test.beforeEach(() => {
  update.resetCache();
  update.setPlatform('win32');
  update.setWindowsBundleRoot(() => BUNDLE);
  update.setInstalledRoot(() => BUNDLE);
  update.setKeptPreviousBuild(() => ({ dir: BUNDLE + '\\.kosmos-update\\previous-' + PREV, version: PREV }));
  update.setWindowsRollback(null);
  update.setWindowsHelperWitnessMs(60000);   // never fires inside a test here; the first word is what is under test
  update.setRollbackAnswerWaitForTests(400);
  update.setBoardContext({ port: null, pid: null });
});
test.afterEach(() => {
  update.resetCache();
  update.setPlatform(null);
  update.setWindowsBundleRoot(null);
  update.setInstalledRoot(null);
  update.setKeptPreviousBuild(null);
  update.setWindowsRollback(null);
  update.setWindowsHelperWitnessMs(null);
  update.setWindowsInstaller(null);
  update.setBoardContext({ port: null, pid: null });
});

/** A journal that reads `first` until the helper has had `afterMs`, then `then`. */
function journalSequence(first, then, afterMs) {
  const at = Date.now();
  return () => (Date.now() - at < afterMs ? first : then);
}
const TOKEN = 'a1b2c3d4e5f60718';   // the journal rollbackToPrevious wrote for this press
const STAGED = { state: 'unfinished', phase: 'staged', outcome: null, because: null, rollback: true, token: TOKEN };

test('kosmos#11076: the helper refusing (not-started) answers the press as a refusal, with its reason, and frees the flag', async () => {
  update.setWindowsRollback(async () => ({ ok: true, token: TOKEN }));
  update.setWindowsJournalReadForTests(journalSequence(STAGED,
    { state: 'finished', phase: 'staged', outcome: 'not-started', because: HOMERS_BECAUSE, rollback: true, token: TOKEN }, 60));
  const first = await update.beginRollback();
  assert.equal(first.ok, false, 'a refused helper was answered as a rollback under way');
  assert.equal(first.because, HOMERS_BECAUSE, 'the press is not given the helper\'s own reason (the route prefixes it)');
  assert.equal(update.alreadyInstalling(), false, 'a refused helper left single-flight held, so no retry could start');
  assert.equal(update.lastAttempt().because, 'the rollback did not start: ' + HOMERS_BECAUSE, 'the attempt the overlay reads does not carry the reason');
});

test('kosmos#11076 review 1: a not-started journal with no reason is still a refusal, said plainly', async () => {
  update.setWindowsRollback(async () => ({ ok: true, token: TOKEN }));
  update.setWindowsJournalReadForTests(journalSequence(STAGED,
    { state: 'finished', phase: 'staged', outcome: 'not-started', because: null, rollback: true, token: TOKEN }, 60));
  const first = await update.beginRollback();
  assert.deepEqual(first, { ok: false, because: 'the helper refused it before it began' });
  assert.equal(update.alreadyInstalling(), false);
});

test('kosmos#11076 (control): a helper that goes past staged answers ok, and the flag stays held for it', async () => {
  update.setWindowsRollback(async () => ({ ok: true, token: TOKEN }));
  update.setWindowsJournalReadForTests(journalSequence(STAGED, { ...STAGED, phase: 'stopping' }, 60));
  const first = await update.beginRollback();
  assert.deepEqual(first, { ok: true });
  assert.equal(update.alreadyInstalling(), true, 'the flag must stay held while the helper stops this board');
});

test('kosmos#11076: a helper that says nothing within the wait is answered ok, as before (the witness still watches)', async () => {
  update.setWindowsRollback(async () => ({ ok: true, token: TOKEN }));
  update.setWindowsJournalReadForTests(() => STAGED);
  const t0 = Date.now();
  const first = await update.beginRollback();
  assert.deepEqual(first, { ok: true, unconfirmed: true });
  assert.ok(Date.now() - t0 >= 350, 'it answered before the wait was up');
  assert.equal(update.alreadyInstalling(), true);
});

test('kosmos#11076: a refusal by the preparation answers the press as a refusal, with its reason', async () => {
  update.setWindowsRollback(async () => ({ ok: false, because: 'a program may still be running from an earlier copy of 0.8.60' }));
  update.setWindowsJournalReadForTests(() => assert.fail('the journal is read only after a helper was started'));
  const first = await update.beginRollback();
  assert.deepEqual(first, { ok: false, because: 'a program may still be running from an earlier copy of 0.8.60' });
  assert.equal(update.alreadyInstalling(), false);
});

test('kosmos#11076: a preparation that throws is a refusal too, never a rejected promise', async () => {
  update.setWindowsRollback(async () => { throw new Error('boom'); });
  const first = await update.beginRollback();
  assert.equal(first.ok, false);
  assert.match(first.because, /boom/);
});

test('kosmos#11076: a press while one is already running answers already, without a second start', async () => {
  let calls = 0;
  update.setWindowsRollback(async () => { calls += 1; return { ok: true, token: TOKEN }; });
  update.setWindowsJournalReadForTests(() => ({ ...STAGED, phase: 'stopping' }));
  await update.beginRollback();
  const again = await update.beginRollback();
  assert.deepEqual(again, { ok: true, already: true });
  assert.equal(calls, 1);
});

test('kosmos#11076: the witness gives a refused helper\'s own reason, not "stopped before it could stop the board"', async () => {
  update.setWindowsHelperWitnessMs(60);
  update.setRollbackAnswerWaitForTests(0);   // the press is answered at once (unconfirmed); the witness settles it later
  update.setWindowsRollback(async () => ({ ok: true, token: TOKEN }));
  let refused = false;
  update.setWindowsJournalReadForTests(() => (refused
    ? { state: 'finished', phase: 'staged', outcome: 'not-started', because: HOMERS_BECAUSE, rollback: true, token: TOKEN } : STAGED));
  const first = await update.beginRollback();
  assert.equal(first.ok, true);
  refused = true;
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(update.alreadyInstalling(), false);
  assert.equal(update.lastAttempt().because, 'the rollback did not start: ' + HOMERS_BECAUSE);
});

test('kosmos#11076 review 2: an earlier rollback\'s refused journal never answers for this press', async () => {
  update.setWindowsRollback(async () => ({ ok: true, token: TOKEN }));
  // The journal still on disk is an EARLIER press's refusal (another token): this press must not read it as its own.
  update.setWindowsJournalReadForTests(() => ({ state: 'finished', phase: 'staged', outcome: 'not-started', because: HOMERS_BECAUSE, rollback: true, token: 'ffffffffffffffff' }));
  const first = await update.beginRollback();
  assert.deepEqual(first, { ok: true, unconfirmed: true }, 'a stale journal was read as this press\'s refusal');
  assert.equal(update.alreadyInstalling(), true, 'a stale journal freed the flag while this press\'s helper may be running');
});

test('kosmos#11076 review 2 (control): a rollback that names no token is never answered from the journal', async () => {
  update.setWindowsRollback(async () => ({ ok: true }));
  update.setWindowsJournalReadForTests(() => ({ ...STAGED, phase: 'stopping', token: null }));
  const first = await update.beginRollback();
  assert.deepEqual(first, { ok: true, unconfirmed: true });
});

test('kosmos#11076 review 3: the witness does not give an earlier press\'s refusal as this attempt\'s reason', async () => {
  update.setWindowsHelperWitnessMs(60);
  update.setRollbackAnswerWaitForTests(0);
  update.setWindowsRollback(async () => ({ ok: true, token: TOKEN }));
  update.setWindowsJournalReadForTests(() => ({ state: 'finished', phase: 'staged', outcome: 'not-started', because: HOMERS_BECAUSE, rollback: true, token: 'ffffffffffffffff' }));
  await update.beginRollback();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(update.alreadyInstalling(), false);
  assert.equal(update.lastAttempt().because, 'the update helper stopped before it could stop the board', 'a stale journal\'s reason was given');
});

test('kosmos#11076 review 5: a journal read that throws is "not yet", and the press is still answered', async () => {
  update.setRollbackAnswerWaitForTests(450);
  update.setWindowsRollback(async () => ({ ok: true, token: TOKEN }));
  let n = 0;
  update.setWindowsJournalReadForTests(() => { n += 1; if (n === 1) throw new Error('scanner holds it'); return { ...STAGED, phase: 'stopping' }; });
  const first = await update.beginRollback();
  assert.deepEqual(first, { ok: true });
  assert.equal(update.alreadyInstalling(), true, 'a throwing read released the flag while the helper was running');
});

test('kosmos#11076 review 5: the forward update\'s witness gives the helper\'s own reason too (no token there)', async () => {
  update.setWindowsHelperWitnessMs(60);
  update.setWindowsJournalReadForTests(() => ({ state: 'finished', phase: 'staged', outcome: 'not-started', because: 'another update is already running', rollback: false, token: 'x' }));
  update.setWindowsInstaller(async () => ({ ok: true }));   // the forward update: begin() names no token
  update.beginInstall({});
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(update.alreadyInstalling(), false);
  assert.equal(update.lastAttempt().because, 'the update did not start: another update is already running');
});
