'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/*
 * kosmos#10167: a test can never READ this computer's real launch jobs. A test that does passes or fails on which
 * agents the computer happens to run (kosmos#10166 was a fixture name a real agent also had), and 160 test files were
 * doing it. The engine's job readers now refuse under `node --test`, by the same test of "real" as kosmos#3605's
 * refusal to write there.
 *
 * No arm here reads the real folder even if the refusal is broken: the reader arms swap fs.statSync, fs.readFileSync,
 * fs.readdirSync and fs.existsSync for recorders first, so a broken guard shows as a recorded read.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-launch-read-refuse-10167-'));
const BOX = path.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_LAUNCH = BOX;

const test = require('node:test');
const assert = require('node:assert/strict');
const create = require('./create');
const machine = require('./machine');
const boardrestart = require('./boardrestart');
const register = require('./register');

const REAL = path.join(os.userInfo().homedir, 'Library', 'LaunchAgents');
const UNDER_TEST = { NODE_TEST_CONTEXT: 'child-v8' };
const SKIP_NOT_MAC = process.platform === 'darwin' ? false : 'the readers under test are the Mac arm (a plist in LaunchAgents)';

/* Runs fn with the launch folder unset (so the engine falls back to the real one) and every fs reader recording
   instead of reading anything under the real folder. Returns what fn threw, what was read there, and the exit code the
   refusal left on this process (then cleared, or this file would fail by the very mechanism it tests). */
function withRealFolder(fn) {
  const names = ['statSync', 'readFileSync', 'readdirSync', 'existsSync'];
  const orig = {}; const reads = [];
  for (const n of names) {
    orig[n] = fs[n];
    fs[n] = function (p, ...a) {
      if (typeof p === 'string' && path.resolve(p).toLowerCase().startsWith(REAL.toLowerCase())) { reads.push(n); const e = new Error('ENOENT (recorded, not read)'); e.code = 'ENOENT'; throw e; }
      return orig[n].call(this, p, ...a);
    };
  }
  delete process.env.AGENT_WORKFORCE_LAUNCH;
  /* CI's node shards and a release cut run with AGENT_WORKFORCE_HOME set to an empty folder (kosmos#9636), and the
     engine then looks for jobs under THAT, which is no real folder and is rightly not refused. This file's subject is
     the real one, so both seams are taken away for the call. (First CI run of this file: six arms red on that arm
     only, each reading null where a refusal was expected.) */
  const cutHome = process.env.AGENT_WORKFORCE_HOME;
  delete process.env.AGENT_WORKFORCE_HOME;
  let threw = null; let exitCode;
  process.exitCode = undefined;
  try { fn(); } catch (e) { threw = e; } finally {
    exitCode = process.exitCode; process.exitCode = undefined;
    process.env.AGENT_WORKFORCE_LAUNCH = BOX;
    if (cutHome !== undefined) process.env.AGENT_WORKFORCE_HOME = cutHome;
    for (const n of names) fs[n] = orig[n];
  }
  return { threw, reads, exitCode };
}

test('#10167: the refusal itself: real folder under test refuses, a sandbox does not, and outside a test nothing does', () => {
  assert.throws(() => create.refuseRealLaunchReadUnderTest(path.join(REAL, 'com.kosmos.agent.x.plist'), UNDER_TEST), /kosmos#10167: refused to read com\.kosmos\.agent\.x\.plist/);
  assert.throws(() => create.refuseRealLaunchReadUnderTest(REAL, UNDER_TEST), /kosmos#10167/, 'the folder itself, as the machine checks name it');
  assert.doesNotThrow(() => create.refuseRealLaunchReadUnderTest(path.join(BOX, 'com.kosmos.agent.x.plist'), UNDER_TEST));
  assert.doesNotThrow(() => create.refuseRealLaunchReadUnderTest(path.join(REAL, 'com.kosmos.agent.x.plist'), {}), 'a real board has no NODE_TEST_CONTEXT and reads its jobs');
  assert.doesNotThrow(() => create.refuseRealLaunchReadUnderTest(REAL + '-other/x.plist', UNDER_TEST), 'a sibling folder with the same prefix is not the real one');
});

test('#10167: the refusal message tells the reader what to set', () => {
  let msg = '';
  try { create.refuseRealLaunchReadUnderTest(path.join(REAL, 'x.plist'), UNDER_TEST); } catch (e) { msg = e.message; }
  assert.match(msg, /AGENT_WORKFORCE_LAUNCH/);
});

test('#10167: asking whether an agent has a job refuses, and reads nothing', { skip: SKIP_NOT_MAC }, () => {
  const r = withRealFolder(() => create.hasJob('lbx10167'));
  assert.match(String(r.threw && r.threw.message), /kosmos#10167/);
  assert.deepEqual(r.reads, []);
});

test('#10167: reading an agent\'s job refuses, and reads nothing', { skip: SKIP_NOT_MAC }, () => {
  const r = withRealFolder(() => create.readJobVerdict('lbx10167', undefined, 'darwin'));
  assert.match(String(r.threw && r.threw.message), /kosmos#10167/);
  assert.deepEqual(r.reads, []);
});

test('#10167: the board\'s self-restart check refuses, and reads nothing', { skip: SKIP_NOT_MAC }, () => {
  const r = withRealFolder(() => boardrestart.canSelfRestart('darwin'));
  assert.match(String(r.threw && r.threw.message), /kosmos#10167/);
  assert.deepEqual(r.reads, []);
});

test('#10167: the machine check\'s start-at-login look refuses, and reads nothing', { skip: SKIP_NOT_MAC }, () => {
  const r = withRealFolder(() => machine.boardAutostartCheck(() => ({ status: 1, stdout: '', stderr: '' }), {}));
  assert.match(String(r.threw && r.threw.message), /kosmos#10167/);
  assert.deepEqual(r.reads, []);
});

test('#10167: the planned model read refuses, and reads nothing', { skip: SKIP_NOT_MAC }, () => {
  const r = withRealFolder(() => create.plannedModelArg('lbx10167'));
  assert.match(String(r.threw && r.threw.message), /kosmos#10167/);
  assert.deepEqual(r.reads, []);
});

test('#10167: the machine check\'s label look refuses, and reads nothing', { skip: SKIP_NOT_MAC }, () => {
  const r = withRealFolder(() => machine.labelTruthCheck(() => ({ status: 1, stdout: '', stderr: '' })));
  assert.match(String(r.threw && r.threw.message), /kosmos#10167/);
  assert.deepEqual(r.reads, []);
});

test('#10167: the survey\'s "has a login job" refuses, and reads nothing', { skip: SKIP_NOT_MAC }, () => {
  const r = withRealFolder(() => register.jobReader('darwin').of('lbx10167'));
  assert.match(String(r.threw && r.threw.message), /kosmos#10167/);
  assert.deepEqual(r.reads, []);
});

test('#10167: the look for someone else\'s starter refuses, and reads nothing', { skip: SKIP_NOT_MAC }, () => {
  const r = withRealFolder(() => register.foreignStarter(SANDBOX, () => ({ status: 1, stdout: '', stderr: '' })));
  assert.match(String(r.threw && r.threw.message), /kosmos#10167/);
  assert.deepEqual(r.reads, []);
});

test('#10167: a caller that swallows the refusal still fails its test file: the exit code is set', { skip: SKIP_NOT_MAC }, () => {
  // readJobVerdict's callers, discover, status and the server all catch everything around these readers.
  const r = withRealFolder(() => { try { create.hasJob('lbx10167'); } catch { /* swallowed, as most callers do */ } });
  assert.equal(r.threw, null);
  assert.equal(r.exitCode, 1, 'node --test fails a file whose process exits non-zero, so the forgotten line is still loud');
  assert.deepEqual(r.reads, []);
});

test('#10167: a refusal asked about another environment (as these tests ask) leaves this process\'s exit code alone', () => {
  process.exitCode = undefined;
  assert.throws(() => create.refuseRealLaunchReadUnderTest(path.join(REAL, 'x.plist'), UNDER_TEST), /kosmos#10167/);
  assert.equal(process.exitCode, undefined);
});

test('#10167 CONTROL: with the launch folder in the sandbox the same asks answer', { skip: SKIP_NOT_MAC }, () => {
  assert.equal(create.hasJob('lbx10167'), false);
  assert.equal(create.jobMissing('lbx10167'), true);
  assert.equal(create.plannedModelArg('lbx10167'), null);
});
