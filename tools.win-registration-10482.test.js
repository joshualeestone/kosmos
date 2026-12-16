'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10482: the launcher's half of "the board refreshes the Start menu entry, the Apps entry and the Path entry at
 * each start" (--refresh-registration, tools/windows/KosmosLauncher.cs). The board's half is
 * engine/win32registration.test.js.
 *
 * 🛑 NEVER RUN IN A REAL-LOOKING BUILD FOLDER HERE. In a Kosmos build the flag registers that folder: it would point this
 * computer's real Start menu entry, Apps entry and Path at a temporary folder. The live check is the device run on the
 * card. These tests read the source, and run the built flag only where it must refuse.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const assert = require('node:assert/strict');

const LAUNCHER = path.join(__dirname, 'tools', 'windows', 'KosmosLauncher.cs');
const SOURCE = fs.readFileSync(LAUNCHER, 'utf8');
const WINDOWS_ONLY = { skip: process.platform !== 'win32' && 'the probe needs Windows and its C# compiler' };

function slice(from, to) {
  const a = SOURCE.indexOf(from);
  assert.ok(a !== -1, 'not found in the launcher: ' + from);
  const b = SOURCE.indexOf(to, a + from.length);
  assert.ok(b !== -1, 'no end after: ' + from);
  return SOURCE.slice(a, b);
}

test('#10482: --refresh-registration is answered at the top of Main, with no box, console, install, update or board', () => {
  const main = slice('static int Main(string[] args)', '\n    }\n');
  const flag = main.indexOf('RefreshRegistrationFlag');
  assert.ok(flag !== -1, 'Main no longer answers --refresh-registration');
  for (const later of ['ConnectToAConsole()', 'string unsafeFolder = UnsafeRunFolderReason(here);', 'if (wantsUninstall) return Uninstall(here, node);']) {
    const at = main.indexOf(later);
    assert.ok(at !== -1 && at > flag, later + ' comes before the --refresh-registration answer');
  }
  const branch = main.slice(flag, main.indexOf('bool wantsConsole'));
  assert.match(branch, /showMessageBoxes = false;[\s\S]*Console\.Out\.Write\(RefreshRegistrationAnswer\(Here\(\)\)\);[\s\S]*return 0;/);
  assert.doesNotMatch(branch, /Process\.Start|ShowMessageBox|RunInstallerDuties|StartBoard|webView/, 'the answer does more than register');
});

test('#10482: the answer registers only a real build in a folder a launch would run from (#1765), and shares the launch\'s own steps', () => {
  const answer = slice('internal static string RefreshRegistrationAnswer(string here)', '\n    }\n');
  const build = answer.indexOf('IsKosmosBuild(here)');
  const unsafe = answer.indexOf('UnsafeRunFolderReason(here)');
  const register = answer.indexOf('RegisterHere(here)');
  assert.ok(build !== -1 && unsafe !== -1 && register !== -1, 'a check or the registration is gone');
  assert.ok(build < register && unsafe < register, 'the folder is registered before it is checked');
  // One copy of the three steps, used by a launch and by the board: the two cannot drift apart.
  const launch = slice('static void RefreshWindowsRegistration(string root)', '\n    }\n');
  assert.match(launch, /RegistrationProblems p = RegisterHere\(root\);/);
  const steps = slice('static RegistrationProblems RegisterHere(string root)', '\n    }\n');
  for (const step of ['RefreshStartMenuShortcut(exe, root)', 'RegisterUninstallEntry(exe, root, version,', 'AddBinToUserPath(root)']) {
    assert.ok(steps.includes(step), 'RegisterHere no longer runs ' + step);
  }
  assert.ok(steps.indexOf('RegisterUninstallEntry') < steps.indexOf('AddBinToUserPath'), 'the Path step must follow the Apps entry, where its entry is recorded');
  assert.equal((SOURCE.match(/AddBinToUserPath\(root\)/g) || []).length, 1, 'a second copy of the Path step');
});

test('#10482: the board runs the step once it answers on its port (inside start().then), guarded so a throw cannot stop it', () => {
  /* Not in the boot block: there a new build that dies while starting would already have started a Kosmos.exe from the
     install folder, which could hold a file while the updater swaps back; and a board that hands off would run it too. */
  const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
  /* With a .catch on the dropped promise: an unhandled rejection would end the board. */
  const call = "try { require('./engine/win32registration').atStart().catch(";
  const at = server.indexOf(call);
  assert.ok(at !== -1, 'the board no longer runs the registration step, inside a try');
  assert.equal(server.indexOf(call, at + 1), -1, 'the step is called twice');
  const serving = server.lastIndexOf('start().then(() => {', at);
  assert.ok(serving !== -1, 'the step is not after the board\'s start().then');
  const between = server.slice(serving, at);
  assert.match(between, /server\.address\(\)\.port/, 'the step is not in the block that runs once the board answers on its port');
  assert.doesNotMatch(between, /\n {4}\}\);?\n/, 'the start().then block closed before the step');
});

test('#10482: the flag is spelled the same in the launcher and the board (the board reads it from the file before running it)', () => {
  const reg = require('./engine/win32registration');
  assert.match(SOURCE, new RegExp('internal const string RefreshRegistrationFlag = "' + reg.FLAG + '";'));
});

test('#10482: the built launcher, run with the flag in a folder that is not a Kosmos build, refuses in one JSON line and starts nothing', WINDOWS_ONLY, (t) => {
  const csc = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  if (!fs.existsSync(csc)) { t.skip('no .NET Framework C# compiler here'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kosmos-reg-10482-'));
  const exe = path.join(dir, 'Kosmos.exe');
  const icon = path.join(__dirname, 'assets', 'kosmos.ico');
  const built = spawnSync(csc, ['/nologo', '/target:winexe', '/platform:anycpu', '/win32icon:' + icon, '/out:' + exe, LAUNCHER], { encoding: 'utf8', windowsHide: true, timeout: 180000 });
  assert.equal(built.status, 0, 'the launcher did not compile: ' + built.stdout + built.stderr);
  const before = new Set(fs.readdirSync(dir));
  const started = Date.now();
  const r = spawnSync(exe, ['--refresh-registration'], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(r.status, 0, 'the launcher failed: ' + r.stdout + r.stderr);
  assert.ok(Date.now() - started < 30000, 'the answer did not come back in time');
  assert.deepEqual(JSON.parse(r.stdout), { done: false, reason: 'this folder is not a Kosmos build' });
  assert.deepEqual(new Set(fs.readdirSync(dir)), before, 'the answer wrote something into the folder');
});
