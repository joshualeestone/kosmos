'use strict';
/**
 * kosmos#9985: only a board whose anchor is the ACCOUNT'S OWN registers the person's board and watchdog tasks.
 *
 * Measured on the Windows box (12-05, #4382's window test): a second Kosmos.exe started with LOCALAPPDATA and APPDATA
 * pointed at a test folder handed off to the INSTALLED Kosmos.exe, which inherited that environment; its board's boot
 * (ensureInstalled) re-registered `Kosmos\board` and `Kosmos\board-watchdog` with `/Create /F` to run node and
 * board-boot.js from the test folder's anchor. No AGENT_WORKFORCE_* was set, so #9557's sandbox guard did not apply.
 *
 * The account's own anchor is read from the account (here the `accountHome` seam), never from the environment. Every
 * schtasks call goes through setRunner and the anchor through setAnchorer, as in win32board.test.js. LOCALAPPDATA is a
 * temp folder, never the operator's own (win32board.test.js's warning); every arm that may register has its task
 * already registered, so nothing writes a claim file.
 */
require('../test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

const SCRATCH = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'kosmos-anchor-9985-'));
const board = require('./win32board');
const win32anchor = require('./win32anchor');

const HOME = nodePath.join(SCRATCH, 'home');   // the account's own profile folder (the accountHome seam)
const LOCAL = nodePath.join(SCRATCH, 'test-local');   // a redirected LOCALAPPDATA, as the measured launch had
const PERSON = { USERNAME: 'joshu', USERDOMAIN: 'PIZZARAMA' };
const REDIRECTED = { ...PERSON, LOCALAPPDATA: LOCAL, APPDATA: nodePath.join(SCRATCH, 'test-roaming') };
const ROOT = 'C:\\kosmos-win';
const BUNDLE_FILES = new Set([ROOT + '\\runtime\\node.exe', ROOT + '\\app\\server.js'].map((f) => f.toLowerCase()));
const exists = (f) => BUNDLE_FILES.has(String(f).toLowerCase());

function anchorOk() {
  return { ok: true, node: nodePath.join(SCRATCH, 'node.exe'), boot: nodePath.join(SCRATCH, 'supervisor-boot.js'), dir: SCRATCH, pointer: nodePath.join(SCRATCH, 'engine-path') };
}
const READY_XML = { ok: true, out: '<?xml version="1.0" encoding="UTF-16"?>\r\n<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">\r\n'
  + '  <Settings>\r\n    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>\r\n  </Settings>\r\n</Task>' };
const VERBOSE = { ok: true, out: '"HostName","TaskName","Next Run Time","Status","Logon Mode","Last Run Time","Last Result"\r\n'
  + '"PIZZARAMA","\\Kosmos\\board","N/A","Ready","Interactive only","12/5/2026 2:52:10 AM","267014"\r\n' };
const NOT_FOUND = { ok: false, out: 'ERROR: The system cannot find the file specified.' };
/* `registered`: whether Kosmos\board is there. The watchdog is always missing, so a boot that may register makes it. */
function runner(registered) {
  const calls = [];
  const fn = (args) => {
    calls.push(args.join(' '));
    if (args[0] !== '/Query') return { ok: true, out: '' };
    if (!args.includes('/TN')) return { ok: true, out: '' };   // the machine's task list: nothing in it
    if (args.includes('Kosmos\\board-watchdog')) return NOT_FOUND;
    if (!registered) return NOT_FOUND;
    return args.includes('/XML') ? READY_XML : args.includes('/V') ? VERBOSE : NOT_FOUND;
  };
  fn.calls = calls;
  return fn;
}
function ensure(env, registered, extra) {
  const r = runner(registered);
  board.setRunner(r);
  const out = board.ensureInstalled({ platform: 'win32', env, home: HOME, accountHome: HOME, root: ROOT, exists, ...(extra || {}) });
  return { out, calls: r.calls, created: r.calls.filter((c) => c.startsWith('/Create')) };
}

test.beforeEach(() => { board.setAnchorer(anchorOk); board.setSpawner(() => ({ unref() {} })); });
test.after(() => {
  board.setAnchorer(null); board.setRunner(null); board.setSpawner(null);
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

test('kosmos#9985: the instrument: the redirected launch\'s anchor follows LOCALAPPDATA, the person\'s is the account\'s own', () => {
  const redirected = win32anchor.anchorDir('win32', HOME, REDIRECTED);
  const own = win32anchor.anchorDir('win32', HOME, {});
  assert.equal(redirected.toLowerCase(), nodePath.win32.join(LOCAL, 'Kosmos', 'runtime').toLowerCase());
  assert.equal(own.toLowerCase(), nodePath.win32.join(HOME, 'AppData', 'Local', 'Kosmos', 'runtime').toLowerCase());
  assert.equal(win32anchor.anchorDir('win32', HOME, PERSON).toLowerCase(), own.toLowerCase(), 'the person\'s own launch is not the account\'s anchor');
});

test('kosmos#9985: a redirected launch leaves a registered board task as it is, and registers no watchdog (the measured case)', () => {
  const { out, calls, created } = ensure(REDIRECTED, true);
  assert.equal(out.action, 'left-elsewhere', JSON.stringify(out));
  assert.equal(out.ok, true);
  assert.deepEqual(created, [], 'the person\'s board or watchdog task was re-registered from another anchor');
  assert.deepEqual(calls, [], 'it spent schtasks time on a task it may not touch');
  assert.ok(out.because.includes(nodePath.win32.join(LOCAL, 'Kosmos', 'runtime')), 'the sentence does not name the folder it was given: ' + out.because);
});

test('kosmos#9985 review 1: a redirected launch does not register a task that is missing either', () => {
  const { out, created } = ensure(REDIRECTED, false);
  assert.equal(out.action, 'left-elsewhere', JSON.stringify(out));
  assert.deepEqual(created, [], 'a missing board or watchdog task was registered from another anchor');
});

test('kosmos#9985 (control): the person\'s own launch refreshes the task and its watchdog, as after every update (and so repairs one pointed elsewhere)', () => {
  const { out, created } = ensure(PERSON, true);
  assert.equal(out.action, 'refreshed', JSON.stringify(out));
  assert.ok(created.some((c) => /\/TN Kosmos\\board \/XML/.test(c)), 'the board task was not refreshed: ' + JSON.stringify(created));
  assert.ok(created.some((c) => /\/TN Kosmos\\board-watchdog /.test(c)), 'the watchdog was not registered: ' + JSON.stringify(created));
});

test('kosmos#9985 (control): LOCALAPPDATA naming the account\'s own folder, in another spelling, is the person\'s own', () => {
  const spelled = { ...PERSON, LOCALAPPDATA: nodePath.win32.join(HOME, 'AppData', 'Local').toUpperCase() + '\\' };
  const { out } = ensure(spelled, true);
  assert.equal(out.action, 'refreshed', JSON.stringify(out));
});

test('kosmos#9985 (control): a sandbox (AGENT_WORKFORCE_DATA) is #9557\'s guard\'s, not this rule\'s', () => {
  const { out } = ensure({ ...REDIRECTED, AGENT_WORKFORCE_DATA: nodePath.join(SCRATCH, 'sandbox-data') }, true);
  assert.notEqual(out.action, 'left-elsewhere', 'this rule answered for a sandbox: ' + JSON.stringify(out));
});

test('kosmos#9985 review 1: Settings\' start-at-sign-in registers no watchdog from a redirected launch', () => {
  const r = runner(true);
  board.setRunner(r);
  const w = board.ensureWatchdog({ platform: 'win32', env: REDIRECTED, home: HOME, accountHome: HOME, root: ROOT, exists: () => true });
  assert.equal(w.ok, false, JSON.stringify(w));
  assert.match(w.because, /account's own/);
  assert.deepEqual(r.calls.filter((c) => c.startsWith('/Create')), []);
  // Control: the person's own launch does register it.
  const r2 = runner(true);
  board.setRunner(r2);
  const mine = board.ensureWatchdog({ platform: 'win32', env: PERSON, home: HOME, accountHome: HOME, root: ROOT, exists: () => true, anchorDir: SCRATCH });
  assert.ok(r2.calls.some((c) => /\/Create .*Kosmos\\board-watchdog/.test(c)), 'control: the person\'s own launch did not register the watchdog: ' + JSON.stringify(mine));
});

test('kosmos#9985 review 2: Settings\' switch from a redirected launch turns the person\'s startup job neither off nor on', () => {
  for (const on of [false, true]) {
    const r = runner(true);
    board.setRunner(r);
    const out = board.setStartAtSignIn(on, { platform: 'win32', env: REDIRECTED, home: HOME, accountHome: HOME, root: ROOT, exists });
    assert.equal(out.ok, false, JSON.stringify(out));
    assert.equal(out.refused, 'not-own-anchor');
    assert.deepEqual(r.calls.filter((c) => c.startsWith('/Change') || c.startsWith('/Create')), [], 'the person\'s startup job was changed from a redirected launch');
  }
  // Control: the person's own launch reaches Task Scheduler (here: the task is on, so "off" switches it).
  const r2 = runner(true);
  board.setRunner(r2);
  board.setStartAtSignIn(false, { platform: 'win32', env: PERSON, home: HOME, accountHome: HOME, root: ROOT, exists });
  assert.ok(r2.calls.some((c) => c.startsWith('/Change /TN Kosmos\\board /DISABLE')), 'control: the person\'s own launch did not switch it: ' + JSON.stringify(r2.calls));
});

test('kosmos#9985: the boot says it left the startup job alone, and the hand-off needs a task it registered', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, 'win32handoff.js'), 'utf8');
  assert.match(src, /if \(!e \|\| !e\.ok \|\| \(e\.action !== 'registered' && e\.action !== 'refreshed'\)\)/, 'the hand-off now hands off to a task this boot left alone');
  const server = fs.readFileSync(nodePath.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /else if \(r\.action === 'left-elsewhere'\) \{[\s\S]{0,400}?process\.stdout\.write\(`\$\{r\.because\}\.\\n`\);/, 'the boot does not say it left the startup job alone');
});
