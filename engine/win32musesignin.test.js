'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #5953: the Windows Meta sign-in (engine/win32musesignin.js). `muse login` is run as a REAL child process:
 * test-support/fake-muse.js (node itself, loaded first through the child's NODE_OPTIONS) prints the lines measured
 * from Muse Code 1.4.6 on Windows and exits the way it did (see the module header). The pure arms run anywhere;
 * the ones that run the child are for a Windows host (they spawn without a shell and kill through taskkill).
 *
 *   node --require <no-schtasks-preload> --test engine/win32musesignin.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aw-win32musesignin-')));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
process.env.XDG_CONFIG_HOME = path.join(SANDBOX, 'xdg');   // never the real auth.json
delete process.env.AGENT_WORKFORCE_MUSE_BIN;

const signin = require('./win32musesignin');
const musestatus = require('./musestatus');
const gate = require('./live-execution');

const FAKE = path.join(__dirname, '..', 'test-support', 'fake-muse.js');
const WINDOWS = process.platform === 'win32';
const NODE_OPTIONS_WAS = process.env.NODE_OPTIONS;
test.after(() => {
  signin.resetForTests(); gate.resetForTests();
  if (NODE_OPTIONS_WAS === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = NODE_OPTIONS_WAS;
  /* On Windows a login child ended through taskkill (asynchronous) can still hold its folder for a moment: EPERM, measured
     on windows-latest (run 46763178785). Node's own retries wait that out; a child still there after them is a leak and
     stays red. */
  fs.rmSync(SANDBOX, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});

/* Muse switched on (the enabled seam: Windows has no switch of its own until kosmos#5953 slice 5), the fake as muse,
   and the opened pages recorded. */
function setup(mode, extra) {
  signin.resetForTests();
  process.env.AGENT_WORKFORCE_MUSE = '1';
  process.env.AGENT_WORKFORCE_MUSE_WINDOWS = '1';
  process.env.FAKE_MUSE_MODE = mode;
  process.env.FAKE_MUSE_WAIT_MS = '300';
  for (const k of ['FAKE_MUSE_COUNTER', 'FAKE_MUSE_ENV_OUT']) delete process.env[k];
  Object.assign(process.env, extra || {});
  process.env.NODE_OPTIONS = ((NODE_OPTIONS_WAS || '') + ' --require ' + FAKE).trim();
  fs.rmSync(musestatus.eventsFolder(), { recursive: true, force: true });
  const opened = [];
  signin.setForTests({ enabled: () => true, museBin: () => ({ installed: true, bin: process.execPath }), open: (l) => opened.push(l) });
  gate.allowLiveExecution();
  return opened;
}
function teardown() {
  signin.resetForTests(); gate.resetForTests();
  for (const k of ['AGENT_WORKFORCE_MUSE', 'AGENT_WORKFORCE_MUSE_WINDOWS', 'FAKE_MUSE_MODE', 'FAKE_MUSE_WAIT_MS', 'FAKE_MUSE_COUNTER', 'FAKE_MUSE_ENV_OUT']) delete process.env[k];
  if (NODE_OPTIONS_WAS === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = NODE_OPTIONS_WAS;
}
async function until(pred, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = pred(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
  return pred();
}
const onWin = { skip: !WINDOWS && 'a Windows host', timeout: 60000 };

/* ---- pure ------------------------------------------------------------------------------------- */

test('pageToOpen: only an https page on Meta\'s own hosts that rides safely on rundll32\'s command line', () => {
  assert.equal(signin.pageToOpen('https://auth.meta.com/activate?user_code=ABCD-EFGH'), 'https://auth.meta.com/activate?user_code=ABCD-EFGH');
  assert.ok(signin.pageToOpen('https://www.meta.ai/device'));
  assert.equal(signin.pageToOpen('http://auth.meta.com/activate'), null, 'not https');
  assert.equal(signin.pageToOpen('https://auth.meta.com.evil.example/activate'), null, 'a look-alike host');
  assert.equal(signin.pageToOpen('https://evilmeta.com/activate'), null, 'a host that only ends in the name');
  assert.equal(signin.pageToOpen('https://auth.meta.com/a,b'), null, 'a comma rundll32 would split on');
  assert.equal(signin.pageToOpen('not a url'), null);
});

test('switched off, nothing starts; the real default is off on Windows; the Mac\'s surface is the same', () => {
  signin.resetForTests();
  let spawned = 0;
  signin.setForTests({ enabled: () => false, spawn: () => { spawned += 1; throw new Error('x'); }, museBin: () => ({ installed: true, bin: 'C:\\muse.exe' }) });
  try {
    assert.deepEqual(signin.start(), { ok: false, because: signin.NOT_ON });
    assert.equal(spawned, 0);
    assert.deepEqual(signin.status(), { state: 'idle' }, 'a refused start left a sign-in behind');
    /* The real default, with no seam: off on Windows until slice 5's switch (musestatus.enabled is darwin-only). */
    signin.resetForTests();
    signin.setForTests({ spawn: () => { spawned += 1; throw new Error('x'); }, museBin: () => ({ installed: true, bin: 'C:\\muse.exe' }) });
    if (process.platform === 'win32') {
      assert.deepEqual(signin.start(), { ok: false, because: signin.NOT_ON });
      assert.equal(spawned, 0);
    }
    assert.deepEqual(signin.status(), { state: 'idle' });
    assert.equal(signin.retry('nope').because, signin.NOT_MINE);
    assert.equal(signin.stop('nope').because, signin.NOT_MINE);
    for (const k of ['start', 'status', 'retry', 'stop']) assert.equal(typeof require('./musesignin')[k], 'function', 'the Mac surface lost ' + k);
  } finally { teardown(); }
});

/* ---- a real `muse login` on a Windows host ------------------------------------------------------ */

test('a Windows host: the code and Meta\'s page are read off the pipe, the page is opened once, and an approval is done and recorded', onWin, async () => {
  const envOut = path.join(SANDBOX, 'env-approve.jsonl');
  const opened = setup('approve', { FAKE_MUSE_ENV_OUT: envOut, FAKE_MUSE_WAIT_MS: '1500' });
  try {
    assert.equal(musestatus.signedIn().signedIn, false, 'CONTROL: signed out before');
    const r = signin.start();
    assert.equal(r.ok, true, JSON.stringify(r));
    const code = await until(() => signin.status().code);
    const st = signin.status();
    assert.deepEqual([st.id, st.state, st.code, st.url], [r.id, 'code', 'WXYZ-1000', 'https://auth.meta.com/activate?user_code=WXYZ-1000']);
    assert.ok(code);
    await until(() => signin.status().state === 'done');
    assert.equal(signin.status().state, 'done', JSON.stringify(signin.status()));
    assert.equal(signin.status().code, undefined, 'a used code is still served');
    assert.deepEqual(opened, ['https://auth.meta.com/activate?user_code=WXYZ-1000'], 'Meta\'s page was not opened exactly once');
    assert.deepEqual(musestatus.signedIn(), { signedIn: true, how: 'kosmos' }, 'Kosmos\'s own sign-in was not recorded');
    const seen = JSON.parse(fs.readFileSync(envOut, 'utf8').trim());
    assert.equal(seen.command, 'login');
    assert.equal(fs.realpathSync(seen.cwd), fs.realpathSync(musestatus.signinFolder()), 'not run in Kosmos\'s own sign-in folder');
    assert.deepEqual([seen.env.XDG_CONFIG_HOME, seen.env.TBH_CREDENTIAL_BACKEND, seen.env.MUSE_LOGIN, seen.env.MUSE_NO_AUTO_UPDATE],
      [musestatus.configHome(), 'file', '1', '1'], 'the login did not get Muse\'s Windows environment');
  } finally { teardown(); }
});

test('a Windows host: "Logged in." followed by a failed exit is NOT done, and nothing is recorded', onWin, async () => {
  setup('approve-fail');
  try {
    signin.start();
    await until(() => signin.status().state === 'failed');
    assert.deepEqual([signin.status().state, signin.status().because], ['failed', signin.NOT_FINISHED]);
    assert.equal(musestatus.signedIn().signedIn, false, 'a sign-in that failed after "Logged in." was recorded as signed in');
  } finally { teardown(); }
});

test('a Windows host: an expired code offers a new one, and "Get a new code" runs a fresh login under the same sign-in', onWin, async () => {
  const counter = path.join(SANDBOX, 'counter-expire');
  fs.rmSync(counter, { force: true });
  setup('expire,approve', { FAKE_MUSE_COUNTER: counter });
  try {
    const r = signin.start();
    await until(() => signin.status().state === 'expired');
    assert.deepEqual(signin.status(), { id: r.id, state: 'expired', because: signin.EXPIRED }, 'an expired code was still served');
    assert.equal(signin.retry('another-id').because, signin.NOT_MINE);
    assert.deepEqual(signin.retry(r.id), { ok: true });
    assert.equal(signin.retry(r.id).because, signin.NO_EXPIRED, 'a second retry started a second login');
    await until(() => signin.status().state === 'done');
    assert.deepEqual([signin.status().id, signin.status().state], [r.id, 'done']);
    assert.equal(fs.readFileSync(counter, 'utf8'), '2', 'not exactly two logins');
  } finally { teardown(); }
});

test('a Windows host: denied, and a failed save, are each said; a failed save is marked', onWin, async () => {
  setup('deny');
  try {
    signin.start();
    await until(() => signin.status().state === 'failed');
    assert.equal(signin.status().because, signin.DENIED);
  } finally { teardown(); }
  setup('unsaved');
  try {
    musestatus.markKosmosSignedIn(Date.now() - 60000);   // an older sign-in must not answer yes beside a failed save
    signin.start();
    await until(() => signin.status().state === 'failed');
    assert.equal(signin.status().because, signin.UNSAVED);
    assert.equal(musestatus.signedIn().signedIn, false, 'an older mark answered yes beside the failed save');
  } finally { teardown(); }
});

test('a Windows host: an address split across two writes is read whole, never cut', onWin, async () => {
  setup('split');
  try {
    signin.start();
    await until(() => signin.status().code);
    assert.equal(signin.status().code, 'WXYZ-1000', 'a cut address put a wrong code in the boxes');
  } finally { teardown(); }
});

test('a Windows host: Stop ends the login process; a stopped sign-in serves no code', onWin, async () => {
  setup('code');
  const killed = [];
  signin.setForTests({ kill: (c) => { killed.push(c.pid); try { c.kill(); } catch { /* gone */ } } });
  try {
    const r = signin.start();
    await until(() => signin.status().code);
    assert.deepEqual(signin.stop(r.id), { ok: true });
    assert.deepEqual(signin.status(), { id: r.id, state: 'stopped' });
    assert.equal(killed.length, 1, 'the login process was not ended');
  } finally { teardown(); }
});

test('a Windows host: no code in time is named, not waited on silently', onWin, async () => {
  setup('code', { FAKE_MUSE_MODE: 'code' });
  signin.setForTests({ museBin: () => ({ installed: true, bin: process.execPath }), stuckMs: 50, spawn: (bin, args, opts) => require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], opts) });
  try {
    signin.start();
    await until(() => signin.status().state === 'stuck');
    assert.deepEqual([signin.status().state, signin.status().because], ['stuck', signin.UNKNOWN]);
  } finally { teardown(); }
});

/* ---- not installed: refused, never installed here (kosmos#5953 slice 4) ------------------------------ */

/* Homer's first build installed Muse Code as the first phase of this start. Slice 4 dropped that: installing is its
   own press (engine/museinstall.js), so a start with no Muse Code refuses with musestatus's words and runs nothing. */
test('not installed: the start refuses with the installer\'s words, starts nothing and leaves no sign-in', () => {
  signin.resetForTests();
  let spawned = 0;
  const because = musestatus.NOT_INSTALLED_BECAUSE;
  signin.setForTests({ enabled: () => true, spawn: () => { spawned += 1; throw new Error('x'); },
    museBin: () => ({ installed: false, bin: 'C:\\K\\muse.exe', because }) });
  gate.allowLiveExecution();
  try {
    assert.deepEqual(signin.start(), { ok: false, because });
    assert.equal(spawned, 0, 'a login was started with no Muse Code');
    assert.deepEqual(signin.status(), { state: 'idle' }, 'an "installing" (or any) sign-in was left behind');
    /* No words of its own: an empty answer falls back to musestatus's. */
    signin.setForTests({ museBin: () => ({ installed: false }) });
    assert.deepEqual(signin.start(), { ok: false, because });
    /* CONTROL: the same start with Muse Code present reaches the spawn. */
    signin.setForTests({ museBin: () => ({ installed: true, bin: 'C:\\K\\muse.exe' }) });
    const r = signin.start();
    assert.equal(spawned, 1, 'CONTROL: an installed Muse Code did not reach the spawn');
    assert.deepEqual([r.ok, r.because], [false, signin.COULD_NOT_START]);
  } finally { teardown(); }
});
