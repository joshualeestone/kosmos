'use strict';
require('../test-support/tmpscope');
/**
 * kosmos#10020: on Windows, Claude Code runs every hook in the bash CLAUDE_CODE_GIT_BASH_PATH names when a settings env
 * sets it. Before this, the start-time guard named neither that program nor what it loads, so a value pointing into a
 * folder the agent can write let the agent replace the shell every hook runs in.
 *
 * Measured on the Windows box (12-05): Git for Windows' bin\bash.exe is a 47 KB launcher that starts ..\usr\bin\bash.exe,
 * which loads msys-2.0.dll (and other msys-*.dll) from usr\bin. Windows environment names are case-blind, and Node's
 * process.env reads claude_code_git_bash_path as CLAUDE_CODE_GIT_BASH_PATH.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const sc = require('./startcommands');

const none = () => { throw Object.assign(new Error('no folder'), { code: 'ENOENT' }); };

test('kosmos#10020: the launcher, the bash it starts, sh, and the msys runtime are all named', () => {
  const got = sc.gitBashProgramFiles('D:\\PortableGit\\bin\\bash.exe', none);
  for (const want of ['D:\\PortableGit\\bin\\bash.exe', 'D:\\PortableGit\\usr\\bin\\bash.exe', 'D:\\PortableGit\\usr\\bin\\sh.exe', 'D:\\PortableGit\\usr\\bin\\msys-2.0.dll']) {
    assert.ok(got.includes(want), want + ' is not named: ' + JSON.stringify(got));
  }
});

test('kosmos#10020: a value naming usr\\bin\\bash.exe directly names the runtime beside it; every msys-*.dll listed there is named', () => {
  const got = sc.gitBashProgramFiles('D:\\G\\usr\\bin\\bash.exe', () => ['bash.exe', 'msys-2.0.dll', 'msys-readline7.dll', 'MSYS-intl-8.DLL', 'other.dll']);
  assert.ok(got.includes('D:\\G\\usr\\bin\\msys-readline7.dll') && got.includes('D:\\G\\usr\\bin\\MSYS-intl-8.DLL'), JSON.stringify(got));
  assert.ok(!got.some((f) => /other\.dll$/i.test(f)), 'a dll that is not msys runtime was named');
  assert.equal(got.filter((f) => /msys-2\.0\.dll$/i.test(f)).length, 1, 'msys-2.0.dll named twice');
});

test('kosmos#10020 (control): a relative value names nothing (Claude Code uses only an absolute one)', () => {
  assert.deepEqual(sc.gitBashProgramFiles('bin\\bash.exe', none), []);
  assert.deepEqual(sc.gitBashProgramFiles('', none), []);
});

/* ---- through startCommandScripts, on Windows -------------------------------------------------------------- */
const WIN_ONLY = process.platform === 'win32' ? {} : { skip: 'CLAUDE_CODE_GIT_BASH_PATH is read on Windows only' };
function scan(env) {
  const agent = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10020-agent-'));
  const home = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-10020-home-'));
  try {
    fs.mkdirSync(nodePath.join(agent, '.claude'), { recursive: true });
    const settings = env ? { env: env(agent) } : {};
    fs.writeFileSync(nodePath.join(agent, '.claude', 'settings.json'), JSON.stringify(settings));
    const r = sc.startCommandScripts(agent, { homes: [home], home, platform: 'win32' });
    return { agent, files: r.files.map((f) => f.toLowerCase()), unsafe: r.unsafe };
  } finally { fs.rmSync(agent, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true }); }
}

test('kosmos#10020: a settings env value in any spelling has its bash, the bash it starts and its runtime named, before they exist', WIN_ONLY, () => {
  for (const key of ['CLAUDE_CODE_GIT_BASH_PATH', 'claude_code_git_bash_path', 'Claude_Code_Git_Bash_Path']) {
    const r = scan((agent) => ({ [key]: nodePath.join(agent, 'PortableGit', 'bin', 'bash.exe') }));
    for (const rel of [['bin', 'bash.exe'], ['usr', 'bin', 'bash.exe'], ['usr', 'bin', 'msys-2.0.dll']]) {
      const want = nodePath.join(r.agent, 'PortableGit', ...rel).toLowerCase();
      assert.ok(r.files.includes(want), key + ': ' + want + ' is not named: ' + JSON.stringify(r.files.filter((f) => /portablegit/.test(f))));
    }
  }
});

test('kosmos#10020 (control): with no such value, no Git Bash file is named', WIN_ONLY, () => {
  const r = scan(null);
  assert.ok(!r.files.some((f) => /msys-2\.0\.dll$|\\usr\\bin\\bash\.exe$/.test(f)), JSON.stringify(r.files));
});
