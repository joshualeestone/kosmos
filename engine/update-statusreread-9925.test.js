'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9925 review 2: a board that cached a finished attempt kept it for its whole life, so a NEWER attempt's status
 * was never seen without a restart. A Kosmos Cloud nightly that stops with exit 96 or 97 does not restart the board
 * (it stops before setup.sh), and the board's own nightly check (cloudnightly decide) has cached the older record by
 * then. So the owner's note (web paintCloudUpdateFailed) read last night's record, and an abort marker from last night
 * hid tonight's failure. A record read from install.status is now replaced on the next view when the file holds a
 * DIFFERENT start (not a newer-sorting one: the cached record came from this same file, so any other start is a later
 * write, and stamps can sort wrong, test 3). A press under way, or ended with no status of its own, is never replaced.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const updates = require('./update');

const NIGHT1 = '2026-12-04T08:41:00Z';
const NIGHT2 = '2026-12-05T08:41:00Z';
function freshRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-9925-'));
  fs.mkdirSync(path.join(root, 'logs'), { recursive: true });
  updates.setInstalledRoot(() => root);
  updates.resetCache();
  return root;
}
const status = (root) => path.join(root, 'logs', 'install.status');
function cleanup() { updates.setInstalledRoot(null); updates.resetCache(); }

test('a cached failure is replaced by a NEWER attempt\'s status on the next view, with no restart', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(status(root), `1 ${NIGHT1}\n`);
  assert.equal(updates.lastAttempt().startedAt, NIGHT1);
  fs.writeFileSync(status(root), `97 ${NIGHT2}\n`);   // the next night: stopped before setup.sh, board not restarted
  const b = updates.lastAttempt();
  assert.equal(b.startedAt, NIGHT2, 'the board kept last night\'s record over a newer status');
  assert.equal(b.code, 97);
  assert.ok(b.endedAt);
});

test('control: a status for the SAME start does not replace the cached record', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(status(root), `96 ${NIGHT2}\n`);
  assert.equal(updates.lastAttempt().code, 96);
  fs.writeFileSync(status(root), `1 ${NIGHT2}\n`);
  assert.equal(updates.lastAttempt().code, 96, 'the same start was re-read');
});

test('a rewrite with a different start replaces it even when that start sorts EARLIER (a clock stepped back)', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(status(root), `96 ${NIGHT2}\n`);
  assert.equal(updates.lastAttempt().code, 96);
  fs.writeFileSync(status(root), `97 ${NIGHT1}\n`);
  assert.equal(updates.lastAttempt().code, 97);
  assert.equal('fromStatus' in updates.lastAttempt(), false, 'the internal tag was served');
});

test('control: a newer SUCCESS (code 0 seeds nothing) leaves the cached record alone, as before', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(status(root), `1 ${NIGHT1}\n`);
  assert.equal(updates.lastAttempt().code, 1);
  fs.writeFileSync(status(root), `0 ${NIGHT2}\n`);
  assert.equal(updates.lastAttempt().code, 1);
});

/* Review 3: the re-read must never replace a press still under way in this board life. A status stamped later than
   the press (a clock stepped back on a fresh VM; the CLI's whole-second stamp sorting after the board's millisecond
   one in the same second) used to swap the press for the old record: the overlay said "failed" on its first poll and
   the press's own exit bookkeeping no longer matched. Red on the first version of the re-read. */
test('a press under way is never replaced by a status file, even one stamped later', (t) => {
  const { EventEmitter } = require('node:events');
  const root = freshRoot();
  updates.setPlatform('darwin');
  t.after(() => { updates.setInstallRunner(null); updates.setPlatform(null); cleanup(); });
  const future = new Date(Date.now() + 3600e3).toISOString();
  fs.writeFileSync(status(root), `1 ${future}\n`);
  assert.equal(updates.lastAttempt().startedAt, future);   // seeded at boot
  const child = new EventEmitter(); child.unref = () => {};
  updates.setInstallRunner(() => child);
  updates.beginInstall({});
  const v = updates.lastAttempt();
  assert.equal(v.endedAt, null, 'the press under way was replaced by a disk record');
  assert.equal(v.code, null);
  assert.notEqual(v.startedAt, future);
});

/* Review 4: a press that ENDED without writing a status of its own (a spawn error, a refusal) is not replaced by an
   older attempt's status either. Red on the start-stamp version of the re-read. */
test('an ended press with no status of its own keeps its record over an older attempt stamped later', (t) => {
  const { EventEmitter } = require('node:events');
  const root = freshRoot();
  updates.setPlatform('darwin');
  t.after(() => { updates.setInstallRunner(null); updates.setPlatform(null); cleanup(); });
  const future = new Date(Date.now() + 3600e3).toISOString();
  fs.writeFileSync(status(root), `1 ${future}\n`);
  assert.equal(updates.lastAttempt().startedAt, future);
  const child = new EventEmitter(); child.unref = () => {};
  updates.setInstallRunner(() => child);
  updates.beginInstall({});
  const pressStart = updates.lastAttempt().startedAt;
  child.emit('error', new Error('EAGAIN'));
  const v = updates.lastAttempt();
  assert.equal(v.startedAt, pressStart, 'the ended press was replaced by the older record');
  assert.ok(v.endedAt);
});

/* Review 5: a press that failed with a status of its own (96 or 97, the board kept running) becomes a status record,
   so the next night's newer status replaces it too. Red before the exit listener tagged it. */
test('a press that ended with its own status is replaced by the next attempt\'s status, with no restart', (t) => {
  const { EventEmitter } = require('node:events');
  const root = freshRoot();
  updates.setPlatform('darwin');
  t.after(() => { updates.setInstallRunner(null); updates.setPlatform(null); cleanup(); });
  const child = new EventEmitter(); child.unref = () => {};
  updates.setInstallRunner(() => child);
  updates.beginInstall({});
  const start = updates.lastAttempt().startedAt;
  fs.writeFileSync(status(root), `97 ${start}\n`);
  child.emit('exit', 0);
  assert.equal(updates.lastAttempt().code, 97);
  assert.equal('fromStatus' in updates.lastAttempt(), false, 'the internal tag was served');
  fs.writeFileSync(status(root), `96 ${NIGHT2}\n`);
  assert.equal(updates.lastAttempt().code, 96, 'the press record was kept over the next attempt\'s status');
});
