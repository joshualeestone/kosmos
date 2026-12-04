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

test('a marker alone reads as interrupted and is re-read on the next view; the served record carries no internal tag', (t) => {
  t.after(cleanup);
  const root = freshRoot();
  fs.writeFileSync(marker(root), START + '\n');
  const a = updates.lastAttempt();
  assert.equal(a.startedAt, START);
  assert.equal(a.code, null);
  assert.match(a.because, /interrupted/);
  assert.equal('fromMarker' in a, false);
  // A later start's marker (a second install, e.g. kosmos update in a terminal) is seen on the next view, not frozen.
  const LATER = '2026-12-04T11:30:00Z';
  fs.writeFileSync(marker(root), LATER + '\n');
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
