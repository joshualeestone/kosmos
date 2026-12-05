'use strict';
require('../test-support/tmpscope');
/**
 * kosmos#10020: on Windows, Claude Code runs every hook (and each start's login shell) in the bash CLAUDE_CODE_GIT_BASH_PATH
 * names when a settings env sets it. Before this, the start-time guard said nothing about it, so a value pointing into a
 * folder the agent can write let the agent replace the shell every hook runs in.
 *
 * Measured on the Windows box (12-05, review 1 of the fix): a bash install runs much more than its own file, all from its
 * own folder: the launcher's usr\bin\bash.exe, msys-2.0.dll, a non-KnownDLL Windows DLL (CRYPTBASE.DLL) placed beside it,
 * the login shell's etc\profile and profile.d, mingw64\bin first on PATH, Cygwin's cyg*.dll. So an install outside the
 * folders a standard account cannot write is reported (the guard then says it is not whole); one under Program Files or
 * Windows needs nothing. Any spelling of the key counts (Windows environment names are case-blind).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const sc = require('./startcommands');

const ENV = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', SystemRoot: 'C:\\Windows' };
const asIs = (p) => p;
const un = (v, env = ENV) => sc.gitBashUnprotected(v, env, asIs);

test('kosmos#10020: a bash under Program Files, Program Files (x86) or Windows is protected; any other is not', () => {
  assert.equal(un('C:\\Program Files\\Git\\bin\\bash.exe'), null);
  assert.equal(un('C:\\Program Files\\Git\\usr\\bin\\bash.exe'), null);
  assert.equal(un('C:\\program files (x86)\\Git\\bin\\sh.exe'), null, 'case');
  assert.equal(un('C:\\Windows\\System32\\bash.exe'), null);
  assert.equal(un('D:\\PortableGit\\bin\\bash.exe'), 'D:\\PortableGit');
  assert.equal(un('D:\\PortableGit\\usr\\bin\\bash.exe'), 'D:\\PortableGit', 'usr\\bin names the same install');
  assert.equal(un('C:\\msys64\\usr\\bin\\bash.exe'), 'C:\\msys64');
  assert.equal(un('C:\\cygwin64\\bin\\bash.exe'), 'C:\\cygwin64');
  // Not fooled by a name that only starts like a protected folder.
  assert.equal(un('C:\\Program Files Evil\\Git\\bin\\bash.exe'), 'C:\\Program Files Evil\\Git');
  // A relative value: Claude Code ignores it, nothing to say.
  assert.equal(un('bin\\bash.exe'), null);
});

test('kosmos#10020: a protected folder named only through the environment counts (another system drive)', () => {
  assert.equal(un('E:\\Apps\\Git\\bin\\bash.exe', { ProgramFiles: 'E:\\Apps' }), null);
});

/* ---- through startCommandScripts, on Windows -------------------------------------------------------------- */
const WIN_ONLY = process.platform === 'win32' ? {} : { skip: 'CLAUDE_CODE_GIT_BASH_PATH is read on Windows only' };
function scan(env) {
  const agent = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10020-agent-'));
  const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10020-home-'));
  try {
    fs.mkdirSync(nodePath.join(agent, '.claude'), { recursive: true });
    fs.writeFileSync(nodePath.join(agent, '.claude', 'settings.json'), JSON.stringify(env ? { env: env(agent) } : {}));
    const r = sc.startCommandScripts(agent, { homes: [home], home, platform: 'win32' });
    return { agent, unsafe: r.unsafe };
  } finally { fs.rmSync(agent, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true }); }
}
const says = (r) => r.unsafe.some((u) => /the bash every hook runs in .* cannot protect/i.test(u));

test('kosmos#10020: a settings env bash in a folder the agent could write is reported, in any spelling of the key, before it exists', WIN_ONLY, () => {
  for (const key of ['CLAUDE_CODE_GIT_BASH_PATH', 'claude_code_git_bash_path', 'Claude_Code_Git_Bash_Path']) {
    const r = scan((agent) => ({ [key]: nodePath.join(agent, 'PortableGit', 'bin', 'bash.exe') }));
    assert.ok(says(r), key + ': not reported: ' + JSON.stringify(r.unsafe));
  }
});

test('kosmos#10020: a value that is not a plain path is reported', WIN_ONLY, () => {
  const r = scan(() => ({ CLAUDE_CODE_GIT_BASH_PATH: ['C:\\agent\\PG\\bin\\bash.exe'] }));
  assert.ok(r.unsafe.some((u) => /CLAUDE_CODE_GIT_BASH_PATH \(not a plain path/.test(u)), JSON.stringify(r.unsafe));
});

test('kosmos#10020 (controls): a Program Files Git, and no value at all, say nothing', WIN_ONLY, () => {
  assert.ok(!says(scan(() => ({ CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Program Files\\Git\\bin\\bash.exe' }))));
  assert.ok(!says(scan(null)));
});
