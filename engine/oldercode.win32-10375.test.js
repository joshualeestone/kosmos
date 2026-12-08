'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10375: a Windows supervisor keeps the code it started with until it restarts (an update moves only the board
 * and the supervisors started after it). Each supervisor now records the Kosmos version it started on in its presence
 * record, and a Windows card carries olderCode when that differs from the board's, or is missing (a supervisor from
 * before records carried it).
 * Off Windows the pipe is a unix socket in the sandbox (the pipePath seam), as engine/win32presence-8415.test.js does.
 *   node --test engine/oldercode.win32-10375.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc10375-')));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch-jobs');   // kosmos#10167: never this computer's real launch jobs
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = path.join(SANDBOX, 'claude.json');
fs.writeFileSync(process.env.AGENT_WORKFORCE_CLAUDE_CONFIG, JSON.stringify({ projects: {} }));

const presence = require('./win32presence');
const status = require('./status');
const BOARD = require('../package.json').version;

let sockN = 0;
const pipePath = () => (process.platform === 'win32' ? undefined : path.join(SANDBOX, 's' + (sockN++) + '.sock'));
const waitFor = async (cond, ms = 3000) => {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 10)); }
  return true;
};
async function started(name, appVersion) {
  const h = presence.start(name, { pipePath: pipePath(), ...(appVersion === undefined ? {} : { appVersion }) });
  assert.ok(await waitFor(() => presence.readPresence(name) !== null), 'premise: the presence record was written');
  return h;
}
test.after(() => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

test('kosmos#10375: a supervisor records the version it started on; by default the one this process loaded', async () => {
  const h = await started('oc-default');
  try {
    assert.equal(presence.startedOnVersion('oc-default'), BOARD);
    assert.equal(JSON.parse(fs.readFileSync(presence.presencePath('oc-default'), 'utf8')).app, BOARD);
  } finally { h.stop(); }
});

test('kosmos#10375: a supervisor on another version marks the card; CONTROL: the board\'s own version does not', async () => {
  const old = await started('oc-old', '0.0.1-older');
  const same = await started('oc-same', BOARD);
  try {
    assert.deepEqual(status.olderCodeFields('oc-old'), { olderCode: true });
    assert.deepEqual(status.olderCodeFields('oc-same'), {});
  } finally { old.stop(); same.stop(); }
});

test('kosmos#10375: a record from before supervisors recorded their version marks the card (older by construction)', async () => {
  const h = await started('oc-pre', BOARD);
  try {
    const at = presence.presencePath('oc-pre');
    const rec = JSON.parse(fs.readFileSync(at, 'utf8'));
    delete rec.app;
    fs.writeFileSync(at, JSON.stringify(rec));
    assert.equal(presence.startedOnVersion('oc-pre'), null, 'premise: the record names no version');
    assert.deepEqual(status.olderCodeFields('oc-pre'), { olderCode: true });
  } finally { h.stop(); }
});

test('kosmos#10375: no live supervisor (no record, or one that ended) is never marked', async () => {
  assert.equal(presence.startedOnVersion('oc-none'), undefined);
  assert.deepEqual(status.olderCodeFields('oc-none'), {});
  const h = await started('oc-ended', '0.0.1-older');
  h.stop();
  assert.equal(presence.readPresence('oc-ended'), null, 'premise: the record went with the supervisor');
  assert.deepEqual(status.olderCodeFields('oc-ended'), {});
});

test('kosmos#10375: a record the presence reader rejects (another format) is no live supervisor, never marked', () => {
  const at = presence.presencePath('oc-bad');
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, JSON.stringify({ v: presence.PRESENCE_VERSION + 1, pid: 4242, pipe: 'p', app: '0.0.1-older' }));
  assert.equal(presence.readPresence('oc-bad'), null, 'premise: the presence reader rejects it');
  assert.equal(presence.startedOnVersion('oc-bad'), undefined);
  assert.deepEqual(status.olderCodeFields('oc-bad'), {});
});

test('kosmos#10375: a record whose supervisor died without removing it is no live supervisor, never marked', async () => {
  const h = await started('oc-dead', '0.0.1-older');
  try {
    assert.equal(presence.startedOnVersion('oc-dead', () => true), '0.0.1-older', 'premise: alive, it is read');
    assert.equal(presence.startedOnVersion('oc-dead', () => false), undefined);
    const pid = presence.readPresence('oc-dead').pid;
    assert.equal(pid, process.pid, 'premise: the record names this process');
    const at = presence.presencePath('oc-dead');
    const rec = JSON.parse(fs.readFileSync(at, 'utf8'));
    /* A pid that just exited (a finished child), so the real pidAlive reads it as gone on Windows too, where an id that
       never existed can answer with another error, which pidAlive counts as alive. */
    const gonePid = require('node:child_process').spawnSync(process.execPath, ['-e', '']).pid;
    assert.ok(Number.isInteger(gonePid) && gonePid > 0, 'premise: the child ran');
    assert.equal(require('./win32orphan').pidAlive(gonePid), false, 'premise: its pid reads as gone');
    fs.writeFileSync(at, JSON.stringify({ ...rec, pid: gonePid }));
    assert.equal(presence.startedOnVersion('oc-dead'), undefined, 'a dead supervisor\'s record was read as live');
    assert.deepEqual(status.olderCodeFields('oc-dead'), {});
    fs.writeFileSync(at, JSON.stringify(rec));   // back to this process's, so stop() removes it
  } finally { h.stop(); }
  assert.equal(presence.readPresence('oc-dead'), null, 'premise: the record was cleaned up');
});

test('kosmos#10375: a supervisor on a NEWER version than the board (a rollback) is marked too', async () => {
  const h = await started('oc-newer', '999.0.0');
  try { assert.deepEqual(status.olderCodeFields('oc-newer'), { olderCode: true }); } finally { h.stop(); }
});

test('kosmos#10375: a supervisor that could not read its own version (app: \'\') is unknown, never marked; the board and the supervisor share one read', async () => {
  const h = await started('oc-unread', '');
  try {
    assert.equal(JSON.parse(fs.readFileSync(presence.presencePath('oc-unread'), 'utf8')).app, '', 'premise: the record says it could not read one');
    assert.equal(presence.startedOnVersion('oc-unread'), undefined);
    assert.deepEqual(status.olderCodeFields('oc-unread'), {});
  } finally { h.stop(); }
  assert.equal(presence.installedVersion(), BOARD, 'the one read is this install\'s package.json');
  const src = fs.readFileSync(path.join(__dirname, 'status.js'), 'utf8');
  const fn = src.slice(src.indexOf('function olderCodeFields('), src.indexOf('\n}\n', src.indexOf('function olderCodeFields(')));
  assert.match(fn, /installedVersion\(\)/, 'the board reads the version through the shared reader');
  assert.doesNotMatch(fn, /package\.json/, 'the board keeps no read of its own');
});

test('kosmos#10375: a reader that throws leaves the card as it was', () => {
  assert.deepEqual(status.olderCodeFields('x', () => { throw new Error('boom'); }), {});
});

test('kosmos#10375: the card carries it only for a Windows agent of ours (source pin: the card needs a whole board)', () => {
  const src = fs.readFileSync(path.join(__dirname, 'status.js'), 'utf8');
  assert.match(src, /\.\.\.\(\(isNamedOurs\(pane\) && require\('\.\/win32roster'\)\.isWin32Pane\(pane\)\) \? olderCodeFields\(pane\.name\) : \{\}\),/);
});

/* END TO END: a real supervisor presence record under the name of a Windows agent, through the real snapshot() with the
   Windows roster and capture the #5949 tests use. */
test('kosmos#10375 END TO END: the Windows card says older code while its supervisor started on another version', async () => {
  const win32roster = require('./win32roster');
  const win32capture = require('./win32capture');
  const RECORD = { 'sid-o': { name: 'oc-e2e', runner: 'claude' }, 'sid-n': { name: 'oc-e2e-new', runner: 'codex' } };
  const rec = { read: () => RECORD };
  const live = (sessionId) => ({ pid: 1, cwd: '/w', kind: 'interactive', startedAt: 1, sessionId, name: 'cwd-' + sessionId, status: 'idle' });
  const agents = [live('sid-o'), live('sid-n')];
  status.setPaneSource(win32roster.make({ run: () => agents, record: rec }));
  status.setPaneCapture(win32capture.make({ run: () => agents, record: rec, log: () => {} }));
  const card = (who) => status.snapshot().agents.find((x) => x.sessionName === who);
  let old = null;
  let now = null;
  try {
    assert.ok(card('oc-e2e'), 'premise: the Windows agent has a card');
    assert.equal('olderCode' in card('oc-e2e'), false, 'marked with no supervisor record at all');
    old = await started('oc-e2e', '0.0.1-older');
    now = await started('oc-e2e-new', BOARD);
    assert.equal(card('oc-e2e').olderCode, true, 'the card did not say its supervisor runs older code');
    assert.equal('olderCode' in card('oc-e2e-new'), false, 'a supervisor on the board\'s version was marked');
    old.stop();
    old = await started('oc-e2e', BOARD);   // the restart: a new supervisor on the board's version
    assert.equal('olderCode' in card('oc-e2e'), false, 'the restart onto the new version did not clear it');
  } finally {
    if (old) old.stop();
    if (now) now.stop();
    status.setPaneSource(null);
    status.setPaneCapture(null);
  }
});
