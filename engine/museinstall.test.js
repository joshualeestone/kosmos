'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/* #6004: installing Muse Code from inside Kosmos. The real installer is never run here: the seam is replaced with a
   fake that writes (or does not write) the launcher where Kosmos looks, which is AGENT_WORKFORCE_MUSE_BIN in this
   sandbox. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeRunnerStub } = require('../test-support/runnerstub');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'muse-install-'));
process.env.AGENT_WORKFORCE_HOME = SANDBOX;
/* kosmos#5953 slice 3: the Windows install writes into Kosmos's runners folder, which follows this variable, not the home
   above. Without it a run that reached the real installer (a mutant of the live-execution gate did, 12-01) writes into
   the real ~/.local/share/kosmos/runners. */
process.env.AGENT_WORKFORCE_RUNNERS_DIR = path.join(SANDBOX, 'runners');
const BIN = path.join(SANDBOX, 'bin', 'muse');
process.env.AGENT_WORKFORCE_MUSE_BIN = BIN;
delete process.env.AGENT_WORKFORCE_MUSE;
const museinstall = require('./museinstall');
test.after(() => { museinstall.resetForTests(); fs.rmSync(SANDBOX, { recursive: true, force: true }); });

// kosmos#8378: writeRunnerStub, so the launcher counts as runnable on Windows too (a .cmd beside it); same path, same body.
const writeLauncher = () => { writeRunnerStub(path.dirname(BIN), path.basename(BIN)); };
function setup({ platform = 'darwin', sandboxOk = true } = {}) {
  fs.rmSync(path.dirname(BIN), { recursive: true, force: true });
  museinstall.resetForTests();
  museinstall.setPlatformForTests(platform);
  museinstall.allowSandboxInstallForTests(sandboxOk);
  const calls = { n: 0 };
  return calls;
}

test('#6004: a working installer puts Muse Code where Kosmos looks, and the answer says installed', async () => {
  const calls = setup();
  museinstall.setInstallerForTests((done) => { calls.n += 1; writeLauncher(); setImmediate(() => done(null)); });
  const r = await museinstall.install();
  assert.deepEqual(r, { ok: true, installed: true });
  assert.equal(calls.n, 1);
});

test('#6004: two presses at once share one run', async () => {
  const calls = setup();
  museinstall.setInstallerForTests((done) => { calls.n += 1; setTimeout(() => { writeLauncher(); done(null); }, 30); });
  const [a, b] = await Promise.all([museinstall.install(), museinstall.install()]);
  assert.deepEqual(a, { ok: true, installed: true });
  assert.deepEqual(b, { ok: true, installed: true });
  assert.equal(calls.n, 1, 'the installer ran twice for two presses at once');
});

/* kosmos#5953 slice 4: /api/muse says "being installed" from this, so it must be true exactly while a run is under way. */
test('kosmos#5953 slice 4: installing() is true while a run is under way, for every press sharing it, and false after', async () => {
  const calls = setup();
  let finish;
  museinstall.setInstallerForTests((done) => { calls.n += 1; finish = () => { writeLauncher(); done(null); }; });
  assert.equal(museinstall.installing(), false, 'CONTROL: nothing under way before a press');
  const a = museinstall.install();
  const b = museinstall.install();
  assert.equal(museinstall.installing(), true, 'a run under way was not reported');
  finish();
  await Promise.all([a, b]);
  await new Promise((r) => setImmediate(r));
  assert.equal(museinstall.installing(), false, 'a finished run was still reported as under way');
  assert.equal(calls.n, 1);
  // A failed run ends it too.
  setup();
  museinstall.setInstallerForTests((done) => { setImmediate(() => done(new Error('exit 1'))); });
  const c = museinstall.install();
  assert.equal(museinstall.installing(), true);
  await c;
  await new Promise((r) => setImmediate(r));
  assert.equal(museinstall.installing(), false, 'a failed run was still reported as under way');
});

/* Review 1 of slice 4: a run that REJECTS (a throw inside installOnce's executor) still ends "installing", and is not an
   unhandled rejection (which ends the board). */
test('kosmos#5953 slice 4: a run that rejects is not reported as under way after, and leaves no unhandled rejection', async () => {
  setup();
  const musestatus = require('./musestatus');
  const realEnabled = musestatus.enabled; const realInstalled = musestatus.installed;
  const unhandled = [];
  const onUnhandled = (e) => { unhandled.push(e); };
  process.on('unhandledRejection', onUnhandled);
  musestatus.enabled = () => true;
  musestatus.installed = () => { throw new Error('planted'); };
  try {
    const p = museinstall.install();
    assert.equal(museinstall.installing(), true);
    await assert.rejects(p, /planted/, 'CONTROL: the planted throw did not reject the run');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(museinstall.installing(), false, 'a rejected run was still reported as under way');
    assert.deepEqual(unhandled, [], 'the tracker left an unhandled rejection');
  } finally {
    musestatus.enabled = realEnabled; musestatus.installed = realInstalled;
    process.off('unhandledRejection', onUnhandled);
  }
});

test('#6004: already installed runs nothing', async () => {
  const calls = setup();
  writeLauncher();
  museinstall.setInstallerForTests((done) => { calls.n += 1; done(null); });
  assert.deepEqual(await museinstall.install(), { ok: true, installed: true });
  assert.equal(calls.n, 0, 'the installer ran with Muse Code already there');
});

test('#6004: an installer that fails, or finishes without the launcher, says which, and nothing is claimed', async () => {
  let calls = setup();
  museinstall.setInstallerForTests((done) => { calls.n += 1; done(new Error('exit 1')); });
  let r = await museinstall.install();
  assert.equal(r.ok, false);
  assert.equal(r.installed, false);
  assert.match(r.because, /did not finish/);
  calls = setup();
  museinstall.setInstallerForTests((done) => { calls.n += 1; done(null); });
  r = await museinstall.install();
  assert.equal(r.ok, false);
  assert.match(r.because, /not found where it installs/);
});

test('#6004: refused, with nothing run, off a Mac, when switched off, and on a board with a different home', async () => {
  const cases = [
    // kosmos#5953 slice 3: Windows now has its own install, refused (nothing run) while Muse is off there, as on a Mac.
    [{ platform: 'win32' }, null, /switched off on this computer/],
    [{ platform: 'linux' }, null, /not available on this computer/],
    [{}, () => { process.env.AGENT_WORKFORCE_MUSE = '0'; }, /switched off/],
    [{ sandboxOk: false }, null, /different home/],
  ];
  for (const [opts, before, because] of cases) {
    const calls = setup(opts);
    if (before) before();
    museinstall.setInstallerForTests((done) => { calls.n += 1; writeLauncher(); done(null); });
    try {
      const r = await museinstall.install();
      assert.equal(r.ok, false, JSON.stringify(opts));
      assert.match(r.because, because);
      assert.equal(calls.n, 0, 'the installer ran though it was refused: ' + JSON.stringify(opts));
    } finally { delete process.env.AGENT_WORKFORCE_MUSE; }
  }
  // CONTROL: the same setup allowed runs the installer, so the refusals above are the guards, not a broken fake.
  const calls = setup();
  museinstall.setInstallerForTests((done) => { calls.n += 1; writeLauncher(); done(null); });
  assert.equal((await museinstall.install()).ok, true);
  assert.equal(calls.n, 1);
});

test('#6004: the installer gets only what an installer needs, stays out of shell profiles, and installs where Kosmos looks', () => {
  const env = museinstall.installerEnv({ PATH: '/usr/bin:/bin', HOME: '/Users/x', SHELL: '/bin/zsh', OPENAI_API_KEY: 'sk-secret',
    AGENT_WORKFORCE_TOKEN: 'tok', KOSMOS_PORT: '16180' });
  assert.equal(env.MUSE_NO_MODIFY_PATH, '1', 'Meta\'s installer would add a PATH line to the person\'s ~/.zshrc');
  assert.equal(env.MUSE_INSTALL_DIR, path.join(os.homedir(), '.local', 'bin'));
  assert.equal(env.PATH, '/usr/bin:/bin');
  for (const k of ['OPENAI_API_KEY', 'AGENT_WORKFORCE_TOKEN', 'KOSMOS_PORT']) assert.equal(env[k], undefined, k + ' reached Meta\'s installer');
  assert.equal(museinstall.INSTALL_URL, 'https://dev.meta.ai/install.sh');
});

test('#6004: the real run gives Meta\'s installer only installerEnv(), refuses http redirects, and runs the saved script with bash', async () => {
  setup();
  museinstall.resetForTests();
  museinstall.setPlatformForTests('darwin');
  museinstall.allowSandboxInstallForTests(true);
  const calls = [];
  museinstall.setExecForTests((cmd, args, opts, cb) => {
    calls.push({ cmd, args, env: opts.env });
    if (cmd === '/usr/bin/curl') { fs.writeFileSync(args[args.indexOf('-o') + 1], '#!/bin/sh\nexit 0\n'); setImmediate(() => cb(null)); return {}; }
    writeLauncher(); setImmediate(() => cb(null)); return { stdin: { end() {} } };
  });
  process.env.KOSMOS_SECRET_FOR_TEST = 'board-only';
  try {
    assert.deepEqual(await museinstall.install(), { ok: true, installed: true });
  } finally { delete process.env.KOSMOS_SECRET_FOR_TEST; museinstall.setExecForTests(null); }
  const curl = calls.find((c) => c.cmd === '/usr/bin/curl');
  const bash = calls.find((c) => c.cmd === '/bin/bash');
  assert.ok(curl && bash, 'the real run did not fetch and then run the installer: ' + JSON.stringify(calls.map((c) => c.cmd)));
  assert.ok(curl.args.includes('--proto-redir') && curl.args[curl.args.indexOf('--proto-redir') + 1] === '=https', 'an http redirect would be followed');
  assert.ok(curl.args.includes('--proto') && curl.args[curl.args.indexOf('--proto') + 1] === '=https', 'a plain http fetch would be allowed');
  assert.equal(curl.args[curl.args.length - 1], museinstall.INSTALL_URL);
  assert.equal(bash.env.MUSE_NO_MODIFY_PATH, '1', 'the installer was not kept out of shell profiles');
  assert.equal(bash.args[0], curl.args[curl.args.indexOf('-o') + 1], 'bash ran a different file from the one curl saved');
  assert.equal(bash.env.MUSE_INSTALL_DIR, path.join(os.homedir(), '.local', 'bin'), 'the installer was not told where Kosmos looks');
  assert.equal(bash.env.KOSMOS_SECRET_FOR_TEST, undefined, 'the board\'s own environment reached Meta\'s installer');
});

test('#6004: inside a test process, with the real seams, Meta\'s installer is never run', async () => {
  setup();
  museinstall.resetForTests();   // the real runInstall and exec, as a forgetful future test would leave them
  museinstall.setPlatformForTests('darwin');
  museinstall.allowSandboxInstallForTests(true);
  const r = await museinstall.install();
  assert.equal(r.ok, false);
  assert.match(r.because, /from a test/, 'a test process would have fetched and run Meta\'s real installer');
});

test('#6004: run with plain node (no --test flags) and the board never started, Meta\'s installer is never run', async () => {
  setup();
  museinstall.resetForTests();
  museinstall.setPlatformForTests('darwin');
  museinstall.allowSandboxInstallForTests(true);
  const live = require('./live-execution');
  live.resetForTests();   // the real-start gate closed, as it is until server.js starts for real
  const argv = process.execArgv;
  process.execArgv = [];   // as `node engine/museinstall.test.js` runs it: inTestProcess() reads false
  let r;
  try {
    assert.equal(live.inTestProcess(), false, 'the plain-node case was not set up');
    r = await museinstall.install();
  } finally { process.execArgv = argv; museinstall.resetForTests(); }
  assert.equal(r.ok, false);
  assert.match(r.because, /only from a running board/, 'a plain-node test run would have fetched and run Meta\'s real installer');
});

/* kosmos#5953 slice 3: on Windows the press installs Muse Code through runners.installMuseWin32 (Meta ships no Windows
   installer). musestatus.enabled('win32') stays false until the Windows switch (slice 5), so the arms that need it on
   swap the module's own enabled for the test and put it back. */
test('kosmos#5953: on Windows the install is off until Muse is, then runs Kosmos\'s own installer once per press group', async () => {
  const musestatus = require('./musestatus');
  const realEnabled = musestatus.enabled;
  const realInstalled = musestatus.installed;
  const calls = [];
  // This file pins AGENT_WORKFORCE_MUSE_BIN for its Mac arms; a pinned copy is a refusal on Windows, so it is cleared here.
  const pinned = process.env.AGENT_WORKFORCE_MUSE_BIN;
  delete process.env.AGENT_WORKFORCE_MUSE_BIN;
  museinstall.setPlatformForTests('win32');
  try {
    museinstall.setWin32InstallerForTests(async () => { calls.push('install'); return { ok: false, because: 'a stand-in' }; });
    let r = await museinstall.install();
    assert.deepEqual([r.ok, r.because, calls.length], [false, 'Meta Muse is switched off on this computer', 0], 'CONTROL: switched off, nothing runs');
    musestatus.enabled = () => true;
    // Review 1: this file runs with a different home set (AGENT_WORKFORCE_HOME, top), which refuses the Mac's install; on
    // Windows it must not (the install writes only into Kosmos's own runners folder), so every install below runs with it.
    assert.ok(process.env.AGENT_WORKFORCE_HOME, 'the different-home case is not set up');
    let have = false;
    musestatus.installed = () => ({ installed: have, bin: null, because: have ? null : 'not here' });
    museinstall.setWin32InstallerForTests(async () => { calls.push('install'); have = true; return { ok: true, version: '1.4.25-R9361.1' }; });
    const [a, b] = await Promise.all([museinstall.install(), museinstall.install()]);
    assert.deepEqual([a.ok, a.installed, a.version, calls.length], [true, true, '1.4.25-R9361.1', 1], 'two presses share one install');
    assert.equal(b, a);
    r = await museinstall.install();
    assert.deepEqual([r.ok, r.installed, calls.length], [true, true, 1], 'installed already: nothing runs');
    // A failed install says Kosmos's own words, never claims an install.
    have = false;
    museinstall.setWin32InstallerForTests(async () => ({ ok: false, because: 'the Muse Code download is not signed by Meta, so it was discarded' }));
    r = await museinstall.install();
    assert.deepEqual([r.ok, r.installed, r.because], [false, false, 'the Muse Code download is not signed by Meta, so it was discarded']);
    // An installer that throws, or says ok while no copy is found, is not an install.
    museinstall.setWin32InstallerForTests(async () => { throw new Error('boom'); });
    assert.equal((await museinstall.install()).ok, false);
    museinstall.setWin32InstallerForTests(async () => ({ ok: true }));
    assert.equal((await museinstall.install()).ok, false, 'an install that says ok but left no verified copy was believed');
    // A pinned Muse Code is never installed over; a different home is not a refusal on Windows.
    process.env.AGENT_WORKFORCE_MUSE_BIN = 'C:\\elsewhere\\muse.exe';
    assert.match((await museinstall.install()).because, /AGENT_WORKFORCE_MUSE_BIN/);
    delete process.env.AGENT_WORKFORCE_MUSE_BIN;
    // The real installer is never run from a test.
    museinstall.setWin32InstallerForTests(null);
    assert.match((await museinstall.install()).because, /from a test/);
  } finally {
    musestatus.enabled = realEnabled; musestatus.installed = realInstalled;
    if (pinned === undefined) delete process.env.AGENT_WORKFORCE_MUSE_BIN; else process.env.AGENT_WORKFORCE_MUSE_BIN = pinned;
    museinstall.resetForTests();
  }
});

test('kosmos#5953 review 1: on Windows, run with plain node and the board never started, the real install never runs', async () => {
  const musestatus = require('./musestatus');
  const realEnabled = musestatus.enabled;
  const realInstalled = musestatus.installed;
  const pinned = process.env.AGENT_WORKFORCE_MUSE_BIN;
  delete process.env.AGENT_WORKFORCE_MUSE_BIN;
  museinstall.resetForTests();
  museinstall.setPlatformForTests('win32');
  musestatus.enabled = () => true;
  musestatus.installed = () => ({ installed: false, bin: null, because: 'not here' });
  const live = require('./live-execution');
  live.resetForTests();   // the real-start gate closed, as it is until server.js starts for real
  const argv = process.execArgv;
  process.execArgv = [];   // as `node engine/museinstall.test.js` runs it: inTestProcess() reads false
  let r;
  try {
    assert.equal(live.inTestProcess(), false, 'the plain-node case was not set up');
    r = await museinstall.install();
  } finally {
    process.execArgv = argv;
    musestatus.enabled = realEnabled; musestatus.installed = realInstalled;
    if (pinned === undefined) delete process.env.AGENT_WORKFORCE_MUSE_BIN; else process.env.AGENT_WORKFORCE_MUSE_BIN = pinned;
    museinstall.resetForTests();
  }
  assert.equal(r.ok, false);
  assert.match(r.because, /only from a running board/, 'a plain-node test run would have downloaded and run Muse Code');
});
