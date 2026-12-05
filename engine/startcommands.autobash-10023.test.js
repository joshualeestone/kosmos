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

test('kosmos#10023 (control): a Git under Program Files, which Claude Code finds first, says nothing', WIN_ONLY, (t) => {
  if (!HAS_PF_GIT) { t.skip('no Git under Program Files on this machine'); return; }
  assert.deepEqual(finds(scan({ env: () => ({}) })), []);
});

test('kosmos#10023 (control): a value Claude Code uses (an existing bash) means it does not look for one itself', WIN_ONLY, (t) => {
  if (!HAS_PF_GIT) { t.skip('no Git under Program Files on this machine'); return; }
  assert.deepEqual(finds(scan({ env: () => ({ CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Program Files\\Git\\bin\\bash.exe' }) })), []);
});
