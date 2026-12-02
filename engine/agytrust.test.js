'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * #3568: engine/agytrust.js pre-answers agy's folder-trust question by adding the agent's folder
 * to ~/.gemini/antigravity-cli/settings.json `trustedWorkspaces`. Every case runs against a
 * sandbox home, never the real one.
 *
 *   node --test engine/agytrust.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const { execFileSync } = require('node:child_process');

const SANDBOX = fs.realpathSync(fs.mkdtempSync(nodePath.join(os.tmpdir(), 'agytrust-')));
process.on('exit', () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ } });

const { trustAgyFolder, settingsPath } = require('./agytrust');
const NO_POSIX_MODES = require('../test-support/skip-on-win32').skipOnWin32('it checks POSIX file modes, which Windows does not keep');   // kosmos#8378

let n = 0;
function home() { n += 1; const h = nodePath.join(SANDBOX, `home${n}`); fs.mkdirSync(h, { recursive: true }); return h; }
function folder(name) { const d = nodePath.join(SANDBOX, 'agents', name); fs.mkdirSync(d, { recursive: true }); return d; }
const read = (h) => JSON.parse(fs.readFileSync(settingsPath(h), 'utf8'));

test('a new folder is added to trustedWorkspaces, creating the settings file if there is none', () => {
  const h = home();
  const dir = folder('ada');
  assert.deepEqual(trustAgyFolder(dir, { home: h }), { ok: true, changed: true });
  assert.deepEqual(read(h).trustedWorkspaces, [dir]);
});

test('every other setting and every existing trusted folder is kept', () => {
  const h = home();
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  fs.writeFileSync(settingsPath(h), JSON.stringify({ trustedWorkspaces: ['/Users/someone'], theme: 'dark', model: { name: 'x' } }));
  const dir = folder('bea');
  trustAgyFolder(dir, { home: h });
  const s = read(h);
  assert.deepEqual(s.trustedWorkspaces, ['/Users/someone', dir]);
  assert.equal(s.theme, 'dark');
  assert.deepEqual(s.model, { name: 'x' });
});

test('running it again changes nothing', () => {
  const h = home();
  const dir = folder('cai');
  trustAgyFolder(dir, { home: h });
  const before = fs.readFileSync(settingsPath(h), 'utf8');
  assert.deepEqual(trustAgyFolder(dir, { home: h }), { ok: true, changed: false });
  assert.equal(fs.readFileSync(settingsPath(h), 'utf8'), before);
});

test('a settings file it cannot parse, or whose list is not a list, is left exactly as it was', () => {
  for (const body of ['{ not json', '[1,2]', JSON.stringify({ trustedWorkspaces: 'oops' })]) {
    const h = home();
    fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
    fs.writeFileSync(settingsPath(h), body);
    const r = trustAgyFolder(folder('dee'), { home: h });
    assert.equal(r.ok, false, `accepted ${body}`);
    assert.equal(fs.readFileSync(settingsPath(h), 'utf8'), body, 'a settings file it could not read was rewritten');
  }
});

test('the folder is recorded as agy sees it, after symlinks (a /tmp folder is /private/tmp)', () => {
  const h = home();
  const real = folder('eli');
  const link = nodePath.join(SANDBOX, 'eli-link');
  fs.symlinkSync(real, link);
  trustAgyFolder(link, { home: h });
  assert.deepEqual(read(h).trustedWorkspaces, [real]);
});

test('a relative, missing or not-yet-created folder is refused and writes nothing', () => {
  const h = home();
  assert.equal(trustAgyFolder('relative/dir', { home: h }).ok, false);
  assert.equal(trustAgyFolder(undefined, { home: h }).ok, false);
  // Not created yet: it cannot be resolved the way agy will record it, so it is not guessed.
  assert.equal(trustAgyFolder(nodePath.join(SANDBOX, 'not-made-yet'), { home: h }).ok, false);
  assert.equal(fs.existsSync(settingsPath(h)), false);
});

test('the settings file keeps its permissions', { skip: NO_POSIX_MODES }, () => {
  const h = home();
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  fs.writeFileSync(settingsPath(h), JSON.stringify({ trustedWorkspaces: [] }), { mode: 0o600 });
  fs.chmodSync(settingsPath(h), 0o600);
  trustAgyFolder(folder('gus'), { home: h });
  assert.equal(fs.statSync(settingsPath(h)).mode & 0o777, 0o600, 'a private settings file became readable by others');
});

test('a symlinked settings file is written through to its target and stays a link', () => {
  const h = home();
  const realFile = nodePath.join(SANDBOX, `dotfiles-${n}`, 'agy-settings.json');
  fs.mkdirSync(nodePath.dirname(realFile), { recursive: true });
  fs.writeFileSync(realFile, JSON.stringify({ theme: 'dark' }));
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  fs.symlinkSync(realFile, settingsPath(h));
  const dir = folder('hal');
  trustAgyFolder(dir, { home: h });
  assert.equal(fs.lstatSync(settingsPath(h)).isSymbolicLink(), true, 'the link was replaced by a plain file');
  assert.deepEqual(JSON.parse(fs.readFileSync(realFile, 'utf8')), { theme: 'dark', trustedWorkspaces: [dir] });
});

test('eight agents starting at once each end up trusted (none overwrites another)', async () => {
  const h = home();
  const script = nodePath.join(__dirname, 'agytrust.js');
  const dirs = Array.from({ length: 8 }, (_, i) => folder(`many${i}`));
  const { spawn } = require('node:child_process');
  const said = []; // kosmos#9491: what each child gave as its reason, so a missing folder names its cause
  await Promise.all(dirs.map((d) => new Promise((resolve, reject) => {
    const c = spawn(process.execPath, [script, d], { env: { PATH: process.env.PATH, HOME: h, USERPROFILE: h } });
    c.stderr.on('data', (b) => said.push(String(b).trim()));
    c.on('close', (code) => (code === 0 ? resolve() : reject(new Error('exit ' + code))));
  })));
  assert.deepEqual([...read(h).trustedWorkspaces].sort(), [...dirs].sort(), 'a concurrent start lost another agent\'s folder; the children said: ' + (said.join(' | ') || 'nothing'));
  const left = fs.readdirSync(nodePath.dirname(settingsPath(h))).filter((f) => f !== 'settings.json');
  assert.deepEqual(left, [], 'a lock or temp file was left behind');
});

test('a lock left by a start that died is taken over', () => {
  const h = home();
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  const lockFile = settingsPath(h) + '.kosmos-lock';
  fs.writeFileSync(lockFile, '');
  const old = new Date(Date.now() - 60 * 1000);
  fs.utimesSync(lockFile, old, old);
  const dir = folder('ivy');
  assert.equal(trustAgyFolder(dir, { home: h }).ok, true);
  assert.deepEqual(read(h).trustedWorkspaces, [dir]);
  assert.equal(fs.existsSync(lockFile), false, 'the lock was not released');
});

test('an odd lock (a folder in its place) ends the wait with a reason instead of spinning', () => {
  const h = home();
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  const lockDir = settingsPath(h) + '.kosmos-lock';
  fs.mkdirSync(lockDir);
  fs.writeFileSync(nodePath.join(lockDir, 'x'), ''); // not removable by a plain unlink
  const old = new Date(Date.now() - 60 * 1000);
  fs.utimesSync(lockDir, old, old); // after the write, which would reset it: the lock must look stale
  const t0 = Date.now();
  const r = trustAgyFolder(folder('kit'), { home: h });
  assert.ok(Date.now() - t0 < 8000, 'the lock wait did not end');
  assert.equal(typeof r.ok, 'boolean');
});

test('a settings link whose target is gone is left alone, not replaced by a plain file', () => {
  const h = home();
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  fs.symlinkSync(nodePath.join(SANDBOX, 'nowhere', 'settings.json'), settingsPath(h));
  const r = trustAgyFolder(folder('lou'), { home: h });
  assert.equal(r.ok, false);
  assert.equal(fs.lstatSync(settingsPath(h)).isSymbolicLink(), true, 'the dangling link was replaced');
});

test('a lock is released only by its owner: a lock someone else holds now is left alone', () => {
  const { _lock } = require('./agytrust');
  const h = home();
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  const held = _lock(settingsPath(h));
  assert.equal(typeof held.release, 'function');
  const lockFile = settingsPath(h) + '.kosmos-lock';
  fs.writeFileSync(lockFile, 'someone-else'); // another start took the path meanwhile
  held.release();
  assert.equal(fs.readFileSync(lockFile, 'utf8'), 'someone-else', 'a release deleted a lock it did not own');
  fs.unlinkSync(lockFile);
  const mine = _lock(settingsPath(h));
  mine.release();
  assert.equal(fs.existsSync(lockFile), false, 'CONTROL: the owner\'s own release removes it');
});

/* kosmos#9491: takes the lock while the first `times` creates of it are refused with `code`, as Windows does while the
   last holder's delete is pending. Answers the lock's own answer, how many creates were tried, and how long it took on
   a clock that moves `step` ms per refusal (the real one would fail these on a slow machine). */
function refusedLock(code, times, platform, step = 25) {
  const { _lock } = require('./agytrust');
  const h = home();
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  const lockFile = settingsPath(h) + '.kosmos-lock';
  const real = fs.openSync;
  const realNow = Date.now;
  const start = realNow();
  let now = start;
  let tried = 0;
  Date.now = () => now;
  fs.openSync = function (p, ...rest) {
    if (String(p) === lockFile) {
      tried += 1;
      if (tried <= times) now += step;
      if (tried <= times) throw Object.assign(new Error(code + ': refused'), { code });
    }
    return real.call(fs, p, ...rest);
  };
  try { const held = _lock(settingsPath(h), { platform }); return { held, tried, took: now - start }; } finally { fs.openSync = real; Date.now = realNow; }
}

for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
  test(`#9491: on Windows a lock create refused with ${code} that passes is waited out; elsewhere it is answered at once`, () => {
    const win = refusedLock(code, 3, 'win32');
    assert.equal(typeof win.held.release, 'function', String(win.held.because));
    assert.equal(win.tried, 4, 'three refusals, then taken');
    win.held.release();
    for (const platform of ['darwin', 'linux']) {
      const r = refusedLock(code, 3, platform);
      assert.equal(r.tried, 1, `${platform} tried again`);
      assert.equal(r.held.because, `agy settings could not be locked (${code})`);
    }
  });
}

test('#9491: on Windows a folder that really refuses is still answered with its code, well inside the lock wait', () => {
  const r = refusedLock('EPERM', Infinity, 'win32', 100);
  assert.equal(r.held.because, 'agy settings could not be locked (EPERM)');
  assert.ok(r.tried > 1, 'CONTROL: it waited before answering');
  // 500 ms from the first refusal (at 100 ms), not the 5 s lock wait.
  assert.equal(r.took, 600);
});

test('#9491: on Windows an error that is not a refusal is answered at once', () => {
  const r = refusedLock('ENOSPC', 3, 'win32');
  assert.equal(r.tried, 1);
  assert.equal(r.held.because, 'agy settings could not be locked (ENOSPC)');
});

test('#9491: a token that could not be written is answered at once with its code, not retried against its own lock', () => {
  const { _lock } = require('./agytrust');
  const h = home();
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  const realWrite = fs.writeSync;
  const realOpen = fs.openSync;
  let opened = 0;
  fs.openSync = function (p, ...rest) { if (String(p).endsWith('.kosmos-lock')) opened += 1; return realOpen.call(fs, p, ...rest); };
  fs.writeSync = () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
  let r;
  try { r = _lock(settingsPath(h), { platform: 'win32' }); } finally { fs.writeSync = realWrite; fs.openSync = realOpen; }
  assert.equal(r.because, 'agy settings could not be locked (EPERM)');
  assert.equal(opened, 1);
});

test('#9491: the bound is on an unbroken run: a held lock seen between two refusals starts it again', () => {
  const { _lock } = require('./agytrust');
  const h = home();
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  const lockFile = settingsPath(h) + '.kosmos-lock';
  const real = fs.openSync;
  const realNow = Date.now;
  let now = realNow();
  // 300 ms a step: each unbroken run spans 300 ms, under the bound; first refusal to last spans 1200 ms, over it.
  const steps = ['EPERM', 'EPERM', 'EEXIST', 'EPERM', 'EPERM'];
  let tried = 0;
  fs.openSync = function (p, ...rest) {
    if (String(p) === lockFile) {
      const code = steps[tried]; tried += 1;
      if (code) { now += 300; throw Object.assign(new Error(code), { code }); }
    }
    return real.call(fs, p, ...rest);
  };
  Date.now = () => now;
  let held;
  try { held = _lock(settingsPath(h), { platform: 'win32' }); } finally { fs.openSync = real; Date.now = realNow; }
  assert.equal(typeof held.release, 'function', String(held.because));
  assert.equal(tried, 6);
  held.release();
});

test('as a script it says why on stderr when it could not add the folder, and still exits 0', () => {
  const h = home();
  fs.mkdirSync(nodePath.dirname(settingsPath(h)), { recursive: true });
  fs.writeFileSync(settingsPath(h), '{ not json');
  const r = require('node:child_process').spawnSync(process.execPath, [nodePath.join(__dirname, 'agytrust.js'), folder('jo')],
    { env: { PATH: process.env.PATH, HOME: h, USERPROFILE: h }, encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /agytrust: agy settings could not be read/);
});

test('as a script (how the supervisor calls it) it trusts the folder under HOME and exits 0, even on a bad argument', () => {
  const h = home();
  const dir = folder('fae');
  const script = nodePath.join(__dirname, 'agytrust.js');
  execFileSync(process.execPath, [script, dir], { env: { PATH: process.env.PATH, HOME: h, USERPROFILE: h } });
  assert.deepEqual(read(h).trustedWorkspaces, [dir]);
  execFileSync(process.execPath, [script], { env: { PATH: process.env.PATH, HOME: h, USERPROFILE: h } }); // throws if it exits non-zero
});

test('#4039: with no home given (the supervisor\'s only call) the settings live in agy\'s dir, which a sandbox moves', () => {
  const saved = { a: process.env.AGENT_WORKFORCE_AGY_HOME, h: process.env.AGENT_WORKFORCE_HOME };
  try {
    delete process.env.AGENT_WORKFORCE_AGY_HOME;
    process.env.AGENT_WORKFORCE_HOME = '/sandbox-4039';
    /* kosmos#8378: built with path.join, so the expected path is this platform's own spelling of it. */
    assert.equal(settingsPath(), nodePath.join('/sandbox-4039', '.gemini', 'antigravity-cli', 'settings.json'));
    process.env.AGENT_WORKFORCE_AGY_HOME = '/agy-4039';
    assert.equal(settingsPath(), nodePath.join('/agy-4039', 'settings.json'));
    assert.equal(require('./agysession').HOME(), '/agy-4039', 'the reader and the trust write disagree about agy\'s dir');
  } finally {
    if (saved.a === undefined) delete process.env.AGENT_WORKFORCE_AGY_HOME; else process.env.AGENT_WORKFORCE_AGY_HOME = saved.a;
    if (saved.h === undefined) delete process.env.AGENT_WORKFORCE_HOME; else process.env.AGENT_WORKFORCE_HOME = saved.h;
  }
});
