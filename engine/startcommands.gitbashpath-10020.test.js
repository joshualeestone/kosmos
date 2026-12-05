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
 * folders a standard account cannot write is reported (the guard then says it is not whole); one under the Program Files
 * folders Windows names needs nothing (nothing under Windows counts). Any spelling of the key counts (case-blind).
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

test('kosmos#10020: a bash under the system drive\'s Program Files or Program Files (x86) is protected; any other is not', () => {
  assert.equal(un('C:\\Program Files\\Git\\bin\\bash.exe'), null);
  assert.equal(un('C:\\Program Files\\Git\\usr\\bin\\bash.exe'), null);
  assert.equal(un('C:\\program files (x86)\\Git\\bin\\sh.exe'), null, 'case');
  assert.equal(un('D:\\PortableGit\\bin\\bash.exe'), 'D:\\PortableGit');
  assert.equal(un('D:\\PortableGit\\usr\\bin\\bash.exe'), 'D:\\PortableGit', 'usr\\bin names the same install');
  assert.equal(un('C:\\msys64\\usr\\bin\\bash.exe'), 'C:\\msys64');
  assert.equal(un('C:\\cygwin64\\bin\\bash.exe'), 'C:\\cygwin64');
  // Not fooled by a name that only starts like a protected folder.
  assert.equal(un('C:\\Program Files Evil\\Git\\bin\\bash.exe'), 'C:\\Program Files Evil\\Git');
  // A relative value: Claude Code ignores it, nothing to say.
  assert.equal(un('bin\\bash.exe'), null);
});

test('kosmos#10020 review 4: the system drive decides which Program Files count; no env ProgramFiles value does', () => {
  assert.equal(un('E:\\Program Files\\Git\\bin\\bash.exe', { SystemDrive: 'E:' }), null, 'the system drive\'s Program Files');
  assert.ok(un('C:\\Users\\x\\Program Files\\Git\\bin\\bash.exe', { ProgramFiles: 'C:\\Users\\x\\Program Files' }), 'a writable folder named Program Files passed as protected');
  assert.ok(un('D:\\Program Files\\Git\\bin\\bash.exe', { ProgramFiles: 'D:\\Program Files' }), 'a user-made D:\\Program Files passed as protected');
});

test('kosmos#10020 review 2/3: nothing under Windows counts; a driveless value, a whole-drive or wrongly named ProgramFiles and a non-shell value are handled', () => {
  // Review 3: System32\bash.exe is WSL's (its start files the person can edit), and System32\Tasks is user-writable.
  assert.ok(un('C:\\Windows\\System32\\bash.exe'), 'WSL\'s System32 bash passed as protected');
  assert.ok(un('C:\\Windows\\System32\\Tasks\\pg\\bin\\bash.exe'), 'System32\\Tasks (user-writable, measured) passed as protected');
  assert.ok(un('C:\\Windows\\SysWOW64\\Tasks\\pg\\usr\\bin\\bash.exe'), 'SysWOW64\\Tasks passed as protected');
  // Review 3: a user-level ProgramFiles naming some writable folder does not make it protected.
  assert.ok(un('C:\\Users\\x\\Tools\\Git\\bin\\bash.exe', { ProgramFiles: 'C:\\Users\\x\\Tools' }), 'a ProgramFiles that is not a Program Files folder made it protected');
  assert.ok(un('C:\\Windows\\tracing\\g\\bin\\bash.exe'), 'Windows\\tracing (user-writable, measured) passed as protected');
  assert.ok(un('C:\\Windows\\Tasks\\bash.exe'), 'Windows\\Tasks (user-writable, measured) passed as protected');
  assert.ok(un('\\Program Files\\Git\\bin\\bash.exe'), 'a driveless value (read on the agent\'s own drive) passed as protected');
  assert.ok(un('C:\\Users\\x\\bin\\bash.exe', { ProgramFiles: 'C:\\' }), 'a ProgramFiles of C:\\ made all of C: protected');
  assert.equal(un('D:\\PortableGit\\bin'), null, 'a value Claude Code ignores (a folder) is not judged');
});

const WIN_LINK = process.platform === 'win32' ? {} : { skip: 'a junction is a Windows link' };
test('kosmos#10020 review 2: a junction in a writable folder that points into Program Files is NOT protected (it can be swapped)', WIN_LINK, (t) => {
  const target = 'C:\\Program Files\\Git';
  if (!fs.existsSync(target)) { t.skip('no Git under Program Files on this machine'); return; }
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10020-link-'));
  try {
    const link = nodePath.join(dir, 'Git');
    fs.symlinkSync(target, link, 'junction');
    assert.ok(sc.gitBashUnprotected(nodePath.join(link, 'bin', 'bash.exe'), ENV), 'a junction to Program Files passed as protected');
    // Control: the real Program Files path through the real resolver is protected.
    assert.equal(sc.gitBashUnprotected(nodePath.join(target, 'bin', 'bash.exe'), ENV), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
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

test('kosmos#10020 review 3/4: the variable in the registry (what a scheduled-task agent gets) is reported, read at the scan, not only the board\'s', WIN_ONLY, (t) => {
  const old = process.env.CLAUDE_CODE_GIT_BASH_PATH;
  delete process.env.CLAUDE_CODE_GIT_BASH_PATH;   // the board started before the person (or an agent's setx) set it
  sc.setGitBashRegistryReaderForTests(() => ({ values: ['D:\\PortableGit\\bin\\bash.exe'], failed: false }));
  t.after(() => { sc.setGitBashRegistryReaderForTests(null); if (old === undefined) delete process.env.CLAUDE_CODE_GIT_BASH_PATH; else process.env.CLAUDE_CODE_GIT_BASH_PATH = old; });
  const r = scan(null);
  assert.ok(r.unsafe.some((u) => /D:\\PortableGit\\bin\\bash\.exe, from this computer's environment/.test(u)), JSON.stringify(r.unsafe));
});

test('kosmos#10020 review 5: a registry value built from other variables (%NAME%) is reported as it stands', WIN_ONLY, (t) => {
  const old = process.env.CLAUDE_CODE_GIT_BASH_PATH;
  delete process.env.CLAUDE_CODE_GIT_BASH_PATH;
  // EVILROOT exists only in the registry (an agent's setx), never in the board's environment.
  sc.setGitBashRegistryReaderForTests(() => ({ values: ['%EVILROOT%\\bin\\bash.exe', '%ProgramFiles%\\Git\\bin\\bash.exe'], programFiles: ['C:\\Program Files'], failed: false }));
  t.after(() => { sc.setGitBashRegistryReaderForTests(null); if (old === undefined) delete process.env.CLAUDE_CODE_GIT_BASH_PATH; else process.env.CLAUDE_CODE_GIT_BASH_PATH = old; });
  const r = scan(null);
  for (const v of ['%EVILROOT%\\bin\\bash.exe', '%ProgramFiles%\\Git\\bin\\bash.exe']) {
    assert.ok(r.unsafe.some((u) => u.includes(v) && /built from other variables/.test(u)), v + ' was not reported: ' + JSON.stringify(r.unsafe));
  }
});

test('kosmos#10020 review 5: the Program Files folders Windows names win over a SystemDrive the person can override', () => {
  assert.ok(sc.gitBashUnprotected('D:\\Program Files\\Git\\bin\\bash.exe', { SystemDrive: 'D:' }, asIs, ['C:\\Program Files', 'C:\\Program Files (x86)']),
    'an overridden SystemDrive made D:\\Program Files protected');
  assert.equal(sc.gitBashUnprotected('C:\\Program Files\\Git\\bin\\bash.exe', { SystemDrive: 'D:' }, asIs, ['C:\\Program Files']), null, 'control');
});

test('kosmos#10020 review 4: a registry read that fails is reported (fail closed)', WIN_ONLY, (t) => {
  sc.setGitBashRegistryReaderForTests(() => ({ values: [], failed: true }));
  t.after(() => sc.setGitBashRegistryReaderForTests(null));
  const r = scan(null);
  assert.ok(r.unsafe.some((u) => /Kosmos could not read it, so the bash every hook runs in is unknown/.test(u)), JSON.stringify(r.unsafe));
});

test('kosmos#10020 review 4: the real registry read answers on this machine (both keys exist), and fails on nothing', WIN_ONLY, () => {
  const r = sc.gitBashRegistryValues();
  assert.equal(r.failed, false, 'the registry read failed on an ordinary machine');
  assert.ok(Array.isArray(r.values));
  // Review 5: and Windows' own Program Files folders, from its known folders.
  assert.ok(r.programFiles.some((p) => /\\Program Files$/i.test(p)), 'no Program Files folder from the known folders: ' + JSON.stringify(r.programFiles));
});

test('kosmos#10020 review 2: the variable set in this computer\'s environment (not a settings env) is reported too', WIN_ONLY, () => {
  const old = process.env.CLAUDE_CODE_GIT_BASH_PATH;
  process.env.CLAUDE_CODE_GIT_BASH_PATH = 'D:\\PortableGit\\bin\\bash.exe';
  try {
    const r = scan(null);
    assert.ok(r.unsafe.some((u) => /from this computer's environment/.test(u)), JSON.stringify(r.unsafe));
  } finally { if (old === undefined) delete process.env.CLAUDE_CODE_GIT_BASH_PATH; else process.env.CLAUDE_CODE_GIT_BASH_PATH = old; }
});

test('kosmos#10020 (controls): a Program Files Git, and no value at all, say nothing', WIN_ONLY, (t) => {
  // Review 3: independent of this machine's own environment (a dev box may have the variable set).
  const old = process.env.CLAUDE_CODE_GIT_BASH_PATH;
  delete process.env.CLAUDE_CODE_GIT_BASH_PATH;
  sc.setGitBashRegistryReaderForTests(() => ({ values: [], failed: false }));
  t.after(() => { sc.setGitBashRegistryReaderForTests(null); if (old === undefined) delete process.env.CLAUDE_CODE_GIT_BASH_PATH; else process.env.CLAUDE_CODE_GIT_BASH_PATH = old; });
  assert.ok(!says(scan(() => ({ CLAUDE_CODE_GIT_BASH_PATH: 'C:\\Program Files\\Git\\bin\\bash.exe' }))));
  assert.ok(!says(scan(null)));
});
