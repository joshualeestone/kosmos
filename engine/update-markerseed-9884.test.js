'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9884: the board the installer starts reads the in-flight marker (logs/install.started) while setup.sh is
 * still on its last steps, and used to keep the "interrupted" record it built from it for its whole life. So a
 * finishing install read as interrupted for good, and a setup.sh failure after the board was up never showed. A record
 * built from the marker is now re-read on every view until the status for that start replaces it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const updates = require('./update');

const START = '2026-12-04T11:00:00Z';
function freshRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-9884-'));
  fs.mkdirSync(path.join(root, 'logs'), { recursive: true });
  updates.setInstalledRoot(() => root);
  updates.resetCache();
  return root;
}
const marker = (root) => path.join(root, 'logs', 'install.started');
const status = (root) => path.join(root, 'logs', 'install.status');
function cleanup() { updates.setInstalledRoot(null); updates.resetCache(); }
/* A marker the installer wrote long enough ago that no install is still on it (AUTO_STILL_RUNNING_MS is 30 minutes). */
function ageMarker(root, minutes) { const t = new Date(Date.now() - minutes * 60 * 1000); fs.utimesSync(marker(root), t, t); }

/* The press overlay's verdict as the 0.8.46 page runs it, copied VERBATIM from web/index.html at 14b09f3a94 (0.8.46's
   What's New commit; byte-identical to 0.8.45 at 3c6149d3f1). For a 0.8.46 to 0.8.47 press this OLD page is the one that
   reads the NEW board's record, so it, not this branch's page, is what the record has to satisfy. kosmos#9881's fix
   (#9886) is not in it. */
function updateVerdict0846(v) {
  const mine = v.attempt && v.myStart && v.attempt.startedAt === v.myStart;
  if (mine && v.attempt.endedAt && v.attempt.code !== 0) return 'failed';
  if (v.reached && v.before && v.now && v.now !== v.before) return 'done';
  const rebooted = v.reached && v.bootBefore && v.bootNow && v.bootNow !== v.bootBefore;
  if (rebooted && v.before && v.now === v.before) return 'did-not-take';
  if (v.elapsedMs >= 3 * 60 * 1000) return 'deadline';
  if (v.elapsedMs >= 90 * 1000 && v.reached && !rebooted) return 'slow';
  return 'waiting';
}

test('an OLD marker alone reads as interrupted and is re-read on the next view; the served record carries no internal tag', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(marker(root), START + '\n');
  ageMarker(root, 31);
  const a = updates.lastAttempt();
  assert.equal(a.startedAt, START);
  assert.equal(a.code, null);
  assert.match(a.because, /interrupted/);
  assert.equal('fromMarker' in a, false);
  // A later start's marker (a second install, e.g. kosmos update in a terminal) is seen on the next view, not frozen.
  const LATER = '2026-12-04T11:30:00Z';
  fs.writeFileSync(marker(root), LATER + '\n');
  ageMarker(root, 31);
  const b = updates.lastAttempt();
  assert.equal(b.startedAt, LATER);
  assert.match(b.because, /interrupted/);
});

test('the installer finishing with a failure after the board read the marker shows the failure', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(marker(root), START + '\n');
  assert.equal(updates.lastAttempt().code, null);
  fs.writeFileSync(status(root), `1 ${START}\n`);
  fs.rmSync(marker(root));
  const a = updates.lastAttempt();
  assert.equal(a.code, 1);
  assert.equal(a.startedAt, START);
  assert.doesNotMatch(a.because, /interrupted/);
});

test('the installer finishing with success after the board read the marker clears the record', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(marker(root), START + '\n');
  assert.equal(updates.lastAttempt().code, null);
  fs.writeFileSync(status(root), `0 ${START}\n`);
  assert.equal(updates.lastAttempt(), null, 'status written, marker not yet removed: the same attempt finished');
  fs.rmSync(marker(root));
  assert.equal(updates.lastAttempt(), null);
});

test('control: a record seeded from the status file is not re-read (only the marker guess is)', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(status(root), `1 ${START}\n`);
  assert.equal(updates.lastAttempt().code, 1);
  fs.rmSync(status(root));
  assert.equal(updates.lastAttempt().code, 1);
});

/* Splinter 12-04 12:14: the exact record from the Cloud box press (0.8.45 to 0.8.46): the new board answered at
   18:08:03 with the marker for the 18:07:58.472Z start present and no status yet, and the pressing page drew "The
   update did not take" at 18:08:04. Red before this change: the old page's verdict was 'failed'. */
const TODAY = '2026-12-04T18:07:58.472Z';
const press = (attempt, over) => updateVerdict0846({ elapsedMs: 6000, reached: true, before: '0.8.46', now: '0.8.47', attempt, myStart: TODAY, bootBefore: 'boot-old', bootNow: 'boot-new', ...over });

test('#9884: a FRESH marker with no status is an install still finishing: served not ended, and the 0.8.46 page says done', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(marker(root), TODAY + '\n');
  const a = updates.lastAttempt();
  assert.equal(a.startedAt, TODAY);
  assert.equal(a.endedAt, null, 'a fresh marker with no status was served as ended');
  assert.equal(a.code, null);
  assert.equal(press(a), 'done', 'the old page would draw "did not take" over an update that worked');
  // Then the shell writes the status and removes the marker: the record clears, still done.
  fs.writeFileSync(status(root), `0 ${TODAY}\n`);
  fs.rmSync(marker(root));
  assert.equal(updates.lastAttempt(), null);
  assert.equal(press(null), 'done');
});

test('#9884 control: a real failure (old board put back, same version) still reads did-not-take, and the failure itself shows once its status lands', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(marker(root), TODAY + '\n');
  const a = updates.lastAttempt();
  assert.equal(press(a, { now: '0.8.46' }), 'did-not-take', 'the put-back board on the same version must not read as fine');
  fs.writeFileSync(status(root), `1 ${TODAY}\n`);
  fs.rmSync(marker(root));
  const b = updates.lastAttempt();
  assert.equal(b.code, 1);
  assert.equal(press(b, { now: '0.8.46' }), 'failed');
  assert.equal(press(b), 'failed', 'a real non-zero exit outranks even a changed version, as #553 pins');
});

test('#9884 control: a marker past the 30-minute bound is an interrupted install, ended, and reads failed as before', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(marker(root), TODAY + '\n');
  ageMarker(root, 31);
  const a = updates.lastAttempt();
  assert.ok(a.endedAt, 'an old marker must read as ended');
  assert.match(a.because, /interrupted/);
  assert.equal(press(a, { now: '0.8.46' }), 'failed');
  // A marker stamped well in the future (a clock set back) is not "fresh" either.
  const t2 = new Date(Date.now() + 5 * 60 * 1000);
  fs.utimesSync(marker(root), t2, t2);
  assert.ok(updates.lastAttempt().endedAt, 'a marker written in the future read as still running');
});

test('#9884: a fresh marker becomes an interrupted one as it ages past the bound, on the same board (no restart)', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(marker(root), TODAY + '\n');
  assert.equal(updates.lastAttempt().endedAt, null);
  ageMarker(root, 31);
  const b = updates.lastAttempt();
  assert.ok(b.endedAt);
  assert.match(b.because, /interrupted/);
});
