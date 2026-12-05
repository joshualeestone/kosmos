'use strict';
require('../test-support/tmpscope');
/**
 * kosmos#10023: when Claude Code does not use a CLAUDE_CODE_GIT_BASH_PATH (none set, or every value it would get is one it
 * ignores), it finds the bash every hook runs in by itself: C:\Program Files\Git\bin\bash.exe, then Program Files (x86),
 * then the first git on the agent's PATH (read from its binary). A Program Files bash is protected; with none there, the
 * bash comes from a PATH the agent can change (a per-user Git, ~\.local\bin), so it is reported (fail closed).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const sc = require('./startcommands');

const WIN_ONLY = process.platform === 'win32' ? {} : { skip: 'Claude Code finds its own bash on Windows only' };
const PF = ['C:\\Program Files', 'C:\\Program Files (x86)'];
const HAS_PF_GIT = (() => { try { return fs.statSync('C:\\Program Files\\Git\\bin\\bash.exe').isFile(); } catch { return false; } })();

/* A scan of a fresh agent folder with its settings env from `env(agent)` and the registry answering `reg`. `hidePF`: every
   path under Program Files reads as missing (this box has a real Git there, which Claude Code would find first). */
function scan({ env, reg = { values: [], programFiles: PF, failed: false }, hidePF = false }) {
  const agent = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10023-agent-'));
  const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10023-home-'));
  const realExists = fs.existsSync;
  const realStat = fs.statSync;
  const oldVar = process.env.CLAUDE_CODE_GIT_BASH_PATH;
  delete process.env.CLAUDE_CODE_GIT_BASH_PATH;
  sc.setGitBashRegistryReaderForTests(() => reg);
  const hidden = (p) => /[\\/]program files/i.test(String(p));
  if (hidePF) {
    fs.existsSync = (p) => (hidden(p) ? false : realExists(p));
    fs.statSync = (p, o) => { if (hidden(p)) throw Object.assign(new Error('ENOENT (hidden by the test)'), { code: 'ENOENT' }); return realStat(p, o); };
  }
  try {
    fs.mkdirSync(nodePath.join(agent, '.claude'), { recursive: true });
    fs.writeFileSync(nodePath.join(agent, '.claude', 'settings.json'), JSON.stringify(env ? { env: env(agent) } : {}));
    const r = sc.startCommandScripts(agent, { homes: [home], home, platform: 'win32' });
    return { agent, unsafe: r.unsafe };
  } finally {
    fs.existsSync = realExists;
    fs.statSync = realStat;
    sc.setGitBashRegistryReaderForTests(null);
    if (oldVar === undefined) delete process.env.CLAUDE_CODE_GIT_BASH_PATH; else process.env.CLAUDE_CODE_GIT_BASH_PATH = oldVar;
    fs.rmSync(agent, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true });
  }
}
const finds = (r) => r.unsafe.filter((u) => /the bash Claude Code finds by itself/.test(u));

test('kosmos#10023: with no Git under Program Files, the bash Claude Code finds comes from the agent\'s PATH and is reported', WIN_ONLY, () => {
  const r = scan({ env: () => ({}), hidePF: true });
  assert.equal(finds(r).length, 1, JSON.stringify(r.unsafe));
  assert.match(finds(r)[0], /first git on the agent's PATH/);
});

test('kosmos#10023 review 1: a set value Claude Code ignores (empty, relative, not a shell, missing, not a string) does not stop the judgment', WIN_ONLY, () => {
  for (const v of ['', 'bash.exe', 'D:\\Tools\\git.exe', 'C:\\Program Files\\Git\\bin\\bash.exe', ['x']]) {
    // With Program Files hidden, even the old Program Files value names a file that is not there: Claude Code falls back.
    const r = scan({ env: () => ({ CLAUDE_CODE_GIT_BASH_PATH: v }), hidePF: true });
    assert.equal(finds(r).length, 1, JSON.stringify(v) + ': ' + JSON.stringify(r.unsafe));
  }
  // The same through the registry (a stale value left after Git moved).
  const viaReg = scan({ env: null, hidePF: true, reg: { values: ['C:\\Program Files\\Git\\bin\\bash.exe'], programFiles: PF, failed: false } });
  assert.equal(finds(viaReg).length, 1, JSON.stringify(viaReg.unsafe));
});

test('kosmos#10023 review 4: the Program Files bash Claude Code finds is itself judged (here Windows names Program Files on another drive)', WIN_ONLY, (t) => {
  if (!HAS_PF_GIT) { t.skip('no Git under Program Files on this machine'); return; }
  const r = scan({ env: () => ({}), reg: { values: [], programFiles: ['D:\\Program Files', 'D:\\Program Files (x86)'], failed: false } });
  assert.ok(finds(r).some((u) => /C:\\Program Files\\Git\\bin\\bash\.exe\) is installed in/i.test(u)), 'the found Program Files bash was not judged: ' + JSON.stringify(r.unsafe));
});

test('kosmos#10023 (control): a Git under Program Files, which Claude Code finds first, says nothing', WIN_ONLY, (t) => {
  if (!HAS_PF_GIT) { t.skip('no Git under Program Files on this machine'); return; }
  assert.deepEqual(finds(scan({ env: () => ({}) })), []);
});

/* Review 2: real files, with Program Files hidden, so each case can only pass for the reason it names. */
function withFile(rel, dir = false) {
  const base = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10023-file-'));
  const at = nodePath.join(base, rel);
  fs.mkdirSync(dir ? at : nodePath.dirname(at), { recursive: true });
  if (!dir) fs.writeFileSync(at, '');
  return { at, done: () => fs.rmSync(base, { recursive: true, force: true }) };
}

test('kosmos#10023 review 2: an existing bash Claude Code would use means it does not look for one itself', WIN_ONLY, () => {
  const f = withFile('PG\\bin\\bash.exe');
  try {
    assert.deepEqual(finds(scan({ env: () => ({ CLAUDE_CODE_GIT_BASH_PATH: f.at }), hidePF: true })), [], 'a used value still triggered the finder\'s report');
  } finally { f.done(); }
});

// (A folder named bash.exe Claude Code would in fact pick, as it checks only that the path exists; the stricter check here
// counts it as not used, which only adds a report. A non-shell and a driveless value are ones it does ignore.)
test('kosmos#10023 review 2: existing paths the check does not count as used (not a shell, a folder named bash.exe, no drive) leave the judgment on', WIN_ONLY, () => {
  const notShell = withFile('Tools\\git.exe');
  const folder = withFile('PG\\bin\\bash.exe', true);
  const forDriveless = withFile('PG2\\bin\\bash.exe');
  try {
    const driveless = forDriveless.at.replace(/^[A-Za-z]:/, '');   // \Users\...\bash.exe: an existing file, named without its drive
    for (const v of [notShell.at, folder.at, driveless]) {
      const r = scan({ env: () => ({ CLAUDE_CODE_GIT_BASH_PATH: v }), hidePF: true });
      assert.equal(finds(r).length, 1, v + ' read as a value Claude Code uses: ' + JSON.stringify(r.unsafe));
    }
  } finally { notShell.done(); folder.done(); forDriveless.done(); }
});

test('kosmos#10023 review 3: the settings value wins over the registry\'s (an unusable settings value means Claude Code searches, whatever the registry holds)', WIN_ONLY, () => {
  const f = withFile('PG\\bin\\bash.exe');
  try {
    const r = scan({ env: () => ({ CLAUDE_CODE_GIT_BASH_PATH: '' }), hidePF: true, reg: { values: [f.at], programFiles: PF, failed: false } });
    assert.equal(finds(r).length, 1, 'a usable registry value hid an unusable settings value: ' + JSON.stringify(r.unsafe));
  } finally { f.done(); }
});

test('kosmos#10023 review 3: every one of this agent\'s tiers must hold a value Claude Code would use (one usable, one not: judged)', WIN_ONLY, () => {
  const f = withFile('PG\\bin\\bash.exe');
  const agent = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10023-agent3-'));
  const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10023-home3-'));
  const realExists = fs.existsSync, realStat = fs.statSync;
  const hidden = (p) => /[\\/]program files/i.test(String(p));
  try {
    fs.mkdirSync(nodePath.join(agent, '.claude'), { recursive: true });
    fs.writeFileSync(nodePath.join(agent, '.claude', 'settings.json'), JSON.stringify({ env: { CLAUDE_CODE_GIT_BASH_PATH: f.at } }));
    fs.writeFileSync(nodePath.join(agent, '.claude', 'settings.local.json'), JSON.stringify({ env: { CLAUDE_CODE_GIT_BASH_PATH: 'D:\\Gone\\bin\\bash.exe' } }));
    fs.existsSync = (p) => (hidden(p) ? false : realExists(p));
    fs.statSync = (p, o) => { if (hidden(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return realStat(p, o); };
    sc.setGitBashRegistryReaderForTests(() => ({ values: [], programFiles: PF, failed: false }));
    const r = sc.startCommandScripts(agent, { homes: [home], home, platform: 'win32' });
    assert.equal(finds(r).length, 1, 'one usable tier hid an unusable one: ' + JSON.stringify(r.unsafe));
  } finally {
    fs.existsSync = realExists; fs.statSync = realStat; sc.setGitBashRegistryReaderForTests(null);
    f.done(); fs.rmSync(agent, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true });
  }
});

test('kosmos#10023 review 2: another account\'s settings do not stand for this agent\'s', WIN_ONLY, () => {
  // startCommandScripts' other homes: a value set only there, to an existing bash, must not switch the judgment off.
  const f = withFile('PG\\bin\\bash.exe');
  const other = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10023-other-'));
  try {
    fs.writeFileSync(nodePath.join(other, 'settings.json'), JSON.stringify({ env: { CLAUDE_CODE_GIT_BASH_PATH: f.at } }));
    const agent = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10023-agent2-'));
    const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10023-home2-'));
    const realExists = fs.existsSync, realStat = fs.statSync;
    const hidden = (p) => /[\\/]program files/i.test(String(p));
    fs.existsSync = (p) => (hidden(p) ? false : realExists(p));
    fs.statSync = (p, o) => { if (hidden(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return realStat(p, o); };
    sc.setGitBashRegistryReaderForTests(() => ({ values: [], programFiles: PF, failed: false }));
    try {
      fs.mkdirSync(nodePath.join(agent, '.claude'), { recursive: true });
      fs.writeFileSync(nodePath.join(agent, '.claude', 'settings.json'), '{}');
      const r = sc.startCommandScripts(agent, { homes: [home, other], home, platform: 'win32' });
      assert.equal(finds(r).length, 1, 'another account\'s value switched the judgment off: ' + JSON.stringify(r.unsafe));
    } finally {
      fs.existsSync = realExists; fs.statSync = realStat; sc.setGitBashRegistryReaderForTests(null);
      fs.rmSync(agent, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true });
    }
  } finally { f.done(); fs.rmSync(other, { recursive: true, force: true }); }
});
