'use strict';
require('../test-support/tmpscope');
/**
 * kosmos#10023: with no CLAUDE_CODE_GIT_BASH_PATH anywhere, Claude Code finds the bash every hook runs in by itself
 * (Program Files Git, then Program Files (x86), then the first git.exe on PATH, <git>\cmd, whose <git>\bin\bash.exe it runs;
 * read from its binary). That bash is now judged as #10020 judges a configured one: an install outside the Program Files
 * folders (a Git installed "only for me", or a settings PATH whose first git.exe is in a writable folder) is reported.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const sc = require('./startcommands');

const WIN_ONLY = process.platform === 'win32' ? {} : { skip: 'Claude Code finds its own bash on Windows only' };
const PF = ['C:\\Program Files', 'C:\\Program Files (x86)'];

/* A scan of a fresh agent folder with its settings env from `env(agent)`, the registry answering `reg`, and every path
   under Program Files reading as missing when `hidePF` (this box has a real Git there, which Claude Code would find first). */
function scan({ env, reg = { values: [], programFiles: PF, failed: false }, hidePF = false, files = [] }) {
  const agent = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10023-agent-'));
  const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10023-home-'));
  const realExists = fs.existsSync;
  const oldVar = process.env.CLAUDE_CODE_GIT_BASH_PATH;
  delete process.env.CLAUDE_CODE_GIT_BASH_PATH;
  sc.setGitBashRegistryReaderForTests(() => reg);
  if (hidePF) fs.existsSync = (p) => (/[\\/]program files/i.test(String(p)) ? false : realExists(p));
  try {
    for (const f of files) { const at = nodePath.join(agent, f); fs.mkdirSync(nodePath.dirname(at), { recursive: true }); fs.writeFileSync(at, ''); }
    fs.mkdirSync(nodePath.join(agent, '.claude'), { recursive: true });
    fs.writeFileSync(nodePath.join(agent, '.claude', 'settings.json'), JSON.stringify(env ? { env: env(agent) } : {}));
    const r = sc.startCommandScripts(agent, { homes: [home], home, platform: 'win32' });
    return { agent, unsafe: r.unsafe };
  } finally {
    fs.existsSync = realExists;
    sc.setGitBashRegistryReaderForTests(null);
    if (oldVar === undefined) delete process.env.CLAUDE_CODE_GIT_BASH_PATH; else process.env.CLAUDE_CODE_GIT_BASH_PATH = oldVar;
    fs.rmSync(agent, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true });
  }
}
const finds = (r) => r.unsafe.filter((u) => /the bash Claude Code finds by itself/.test(u));
const USER_GIT = ['UG\\cmd\\git.exe', 'UG\\bin\\bash.exe'];

test('kosmos#10023: a Git found through a settings PATH in a folder the agent can write is reported', WIN_ONLY, () => {
  const r = scan({ env: (agent) => ({ PATH: nodePath.join(agent, 'UG', 'cmd') }), hidePF: true, files: USER_GIT });
  assert.equal(finds(r).length, 1, JSON.stringify(r.unsafe));
  assert.ok(finds(r)[0].toLowerCase().includes(nodePath.join(r.agent, 'UG', 'bin', 'bash.exe').toLowerCase()), finds(r)[0]);
});

test('kosmos#10023 (control): a Program Files Git, which Claude Code finds first, says nothing', WIN_ONLY, (t) => {
  if (!fs.existsSync('C:\\Program Files\\Git\\bin\\bash.exe')) { t.skip('no Git under Program Files on this machine'); return; }
  const r = scan({ env: (agent) => ({ PATH: nodePath.join(agent, 'UG', 'cmd') }), files: USER_GIT });
  assert.deepEqual(finds(r), [], JSON.stringify(r.unsafe));
});

test('kosmos#10023 (control): with CLAUDE_CODE_GIT_BASH_PATH set, the found bash is not judged (#10020 judges the set one)', WIN_ONLY, () => {
  const r = scan({ env: (agent) => ({ PATH: nodePath.join(agent, 'UG', 'cmd'), CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Program Files\\Git\\bin\\bash.exe' }), hidePF: true, files: USER_GIT });
  assert.deepEqual(finds(r), [], JSON.stringify(r.unsafe));
  const viaReg = scan({ env: (agent) => ({ PATH: nodePath.join(agent, 'UG', 'cmd') }), hidePF: true, files: USER_GIT,
    reg: { values: ['C:\\Program Files\\Git\\bin\\bash.exe'], programFiles: PF, failed: false } });
  assert.deepEqual(finds(viaReg), [], 'a registry value did not count as set: ' + JSON.stringify(viaReg.unsafe));
});

test('kosmos#10023 (control): no Git anywhere says nothing (Claude Code then runs no hook in a bash)', WIN_ONLY, () => {
  const r = scan({ env: () => ({ PATH: 'Z:\\nowhere' }), hidePF: true });
  assert.deepEqual(finds(r), [], JSON.stringify(r.unsafe));
});
