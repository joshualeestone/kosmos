'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10451: the instructions Kosmos writes for an agent spell its command `kosmos` (bare) where the agent's own
 * PATH runs this very file, and keep the full path where it does not. A person's permission rule for the bare
 * `kosmos` then matches, and a different `kosmos` on PATH is never taught.
 *
 * The login-shell lookup is replaced through _bareForTest, so no real shell starts.
 *
 *   node --test engine/clipath-bare-10451.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const clipath = require('./clipath');
const { kosmosCli, kosmosCliShown, lookupAnswer, _bareForTest } = clipath;

const SKIP = process.platform === 'win32' && 'Windows already teaches the bare word (its path carries backslashes)';

/* The file this checkout teaches. In a source checkout it is <repo>/install/kosmos; installed, $KOSMOS_HOME/bin/kosmos. */
const CLI = kosmosCli();

/* The full path as taught today, with the lookup answering nothing. */
function shownWithNoAnswer() {
  _bareForTest((done) => done(new Error('no shell'), ''));
  const v = kosmosCliShown();
  _bareForTest(null);
  return v;
}

/* Asks once (which starts the lookup), lets the seam answer synchronously, then asks again. */
function shownAfter(stdout, err) {
  _bareForTest((done) => done(err || null, stdout));
  const first = kosmosCliShown();
  const second = kosmosCliShown();
  _bareForTest(null);
  return { first, second };
}

function linkTo(target) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-clipath-10451-'));
  const link = path.join(dir, 'kosmos');
  fs.symlinkSync(target, link);
  return link;
}

test('the checkout teaches a path, so both arms below are meaningful', { skip: SKIP }, () => {
  assert.notStrictEqual(CLI, 'kosmos', 'kosmosCli() found no file here; this test needs one');
  assert.ok(path.isAbsolute(CLI), CLI);
});

test('bare arm: PATH finds this same file through a link (as ~/.local/bin/kosmos is), so `kosmos` is taught', { skip: SKIP }, () => {
  const { second } = shownAfter(linkTo(CLI) + '\n');
  assert.strictEqual(second, 'kosmos');
});

test('bare arm: PATH finds this same file by its own path, after lines a profile printed', { skip: SKIP }, () => {
  const { second } = shownAfter('Welcome back\n' + CLI + '\n');
  assert.strictEqual(second, 'kosmos');
});

test('full-path arm: PATH finds a DIFFERENT kosmos, so the full path stays', { skip: SKIP }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-clipath-10451-'));
  const other = path.join(dir, 'kosmos');
  fs.writeFileSync(other, '#!/bin/sh\necho another\n', { mode: 0o755 });
  const { second } = shownAfter(other + '\n');
  assert.strictEqual(second, shownWithNoAnswer());
  assert.notStrictEqual(second, 'kosmos');
});

test('full-path arm: PATH finds nothing, an alias, or the lookup fails or times out', { skip: SKIP }, () => {
  const full = shownWithNoAnswer();
  for (const [stdout, err] of [['', null], ['alias kosmos=\'/somewhere/kosmos\'\n', null], ['kosmos\n', null], [CLI + '\n', new Error('timed out')]]) {
    const { second } = shownAfter(stdout, err);
    assert.strictEqual(second, full, JSON.stringify(stdout));
  }
});

test('until the lookup has answered, the full path is taught (a teaching line never waits on a shell)', { skip: SKIP }, () => {
  let answer = null;
  _bareForTest((done) => { answer = done; });   // the lookup is started but has not answered
  const before = kosmosCliShown();
  assert.notStrictEqual(before, 'kosmos');
  answer(null, CLI + '\n');
  assert.strictEqual(kosmosCliShown(), 'kosmos', 'the answer is used once it arrives');
  _bareForTest(null);
});

test('a test probeRoot is never taught bare, whatever PATH says', { skip: SKIP }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-clipath-10451-'));
  fs.mkdirSync(path.join(root, 'bin'));
  fs.mkdirSync(path.join(root, 'app'));
  fs.writeFileSync(path.join(root, 'bin', 'kosmos'), '#!/bin/sh\n', { mode: 0o755 });
  fs.writeFileSync(path.join(root, 'app', 'server.js'), '');
  _bareForTest((done) => done(null, path.join(root, 'bin', 'kosmos') + '\n'));
  kosmosCliShown(root);
  assert.strictEqual(kosmosCliShown(root), path.join(root, 'bin', 'kosmos'));
  _bareForTest(null);
});

test('the lookup is asked once while it runs, not once per teaching line', { skip: SKIP }, () => {
  let calls = 0;
  let answer = null;
  _bareForTest((done) => { calls += 1; answer = done; });
  for (let i = 0; i < 5; i++) kosmosCliShown();
  assert.strictEqual(calls, 1);
  answer(null, CLI + '\n');
  for (let i = 0; i < 5; i++) kosmosCliShown();
  assert.strictEqual(calls, 1, 'a fresh answer is reused');
  _bareForTest(null);
});

test('lookupAnswer keeps only the last absolute path', () => {
  assert.strictEqual(lookupAnswer('hello\n/a/b/kosmos\n'), '/a/b/kosmos');
  assert.strictEqual(lookupAnswer('kosmos\n'), null);
  assert.strictEqual(lookupAnswer('alias kosmos=x\n'), null);
  assert.strictEqual(lookupAnswer(''), null);
  assert.strictEqual(lookupAnswer(undefined), null);
});

test('under a test run, the real login shell is never started (no seam: the full path, and no child)', { skip: SKIP }, () => {
  _bareForTest(null);
  const cp = require('node:child_process');
  const orig = cp.execFile;
  let started = 0;
  cp.execFile = (...a) => { started += 1; return orig(...a); };
  try {
    kosmosCliShown();
    kosmosCliShown();
  } finally { cp.execFile = orig; }
  assert.strictEqual(started, 0);
  assert.notStrictEqual(kosmosCliShown(), 'kosmos');
});
