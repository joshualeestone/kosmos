'use strict';
/**
 * kosmos#9985: a refresh never moves the person's board task to another anchor that still holds a board.
 *
 * Measured on the Windows box (12-05, #4382's window test): a second Kosmos.exe started with LOCALAPPDATA and APPDATA
 * pointed at a test folder handed off to the INSTALLED Kosmos.exe, which inherited that environment; its board's boot
 * (ensureInstalled) re-registered `Kosmos\board` and `Kosmos\board-watchdog` with `/Create /F` to run node and
 * board-boot.js from the test folder's anchor. No AGENT_WORKFORCE_* was set, so #9557's sandbox guard did not apply.
 *
 * Every schtasks call goes through setRunner and the anchor through setAnchorer, as in win32board.test.js; the task's
 * definition is a stub `/Query /XML` answer carrying the command line, and `exists` says which board-boot.js is on disk.
 * LOCALAPPDATA is a temp folder here, never the operator's own (win32board.test.js's warning), and every task in these
 * tests is already registered, so nothing writes a claim file.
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

const LOCAL = nodePath.join(SCRATCH, 'local');
const ENV = { USERNAME: 'joshu', USERDOMAIN: 'PIZZARAMA', LOCALAPPDATA: LOCAL };
const HOME = nodePath.join(SCRATCH, 'home');
const OURS = win32anchor.anchorDir('win32', HOME, ENV);   // this launch's anchor: <LOCALAPPDATA>\Kosmos\runtime
const OURS_BOOT = OURS + '\\board-boot.js';
const OTHER = 'C:\\Users\\joshu\\AppData\\Local\\Kosmos\\runtime';   // the installed board's anchor, named in the task
const OTHER_BOOT = OTHER + '\\board-boot.js';
const ROOT = 'C:\\kosmos-win';
const BUNDLE_FILES = [ROOT + '\\runtime\\node.exe', ROOT + '\\app\\server.js'];

function anchorOk() {
  return { ok: true, node: nodePath.join(SCRATCH, 'node.exe'), boot: nodePath.join(SCRATCH, 'supervisor-boot.js'), dir: SCRATCH, pointer: nodePath.join(SCRATCH, 'engine-path') };
}
function xmlRunning(node, boot) {
  return { ok: true, out: '<?xml version="1.0" encoding="UTF-16"?>\r\n'
    + '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">\r\n'
    + '  <Settings>\r\n    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>\r\n  </Settings>\r\n'
    + '  <Triggers>\r\n    <LogonTrigger>\r\n      <UserId>PIZZARAMA\\joshu</UserId>\r\n    </LogonTrigger>\r\n  </Triggers>\r\n'
    + '  <Actions Context="Author">\r\n    <Exec>\r\n'
    + '      <Command>' + node + '</Command>\r\n'
    + (boot ? '      <Arguments>"' + boot + '"</Arguments>\r\n' : '')
    + '    </Exec>\r\n  </Actions>\r\n</Task>' };
}
function verbose() {
  return { ok: true, out: '"HostName","TaskName","Next Run Time","Status","Logon Mode","Last Run Time","Last Result"\r\n'
    + '"PIZZARAMA","\\Kosmos\\board","N/A","Running","Interactive only","12/5/2026 2:52:10 AM","267009"\r\n' };
}
function runner(xml) {
  const calls = [];
  const fn = (args) => {
    calls.push(args.join(' '));
    if (args[0] === '/Query') return args.includes('/XML') ? xml : args.includes('/V') ? verbose() : { ok: false, out: 'ERROR: The system cannot find the file specified.' };
    return { ok: true, out: '' };
  };
  fn.calls = calls;
  return fn;
}
/* `onDisk`: the board-boot.js files present besides the bundle's own two. */
function ensure(xml, onDisk) {
  const r = runner(xml);
  board.setRunner(r);
  const there = new Set([...BUNDLE_FILES, ...onDisk].map((f) => f.toLowerCase()));
  const out = board.ensureInstalled({ platform: 'win32', env: ENV, home: HOME, root: ROOT, exists: (f) => there.has(String(f).toLowerCase()) });
  return { out, calls: r.calls, created: r.calls.filter((c) => c.startsWith('/Create')) };
}

test.beforeEach(() => { board.setAnchorer(anchorOk); board.setSpawner(() => ({ unref() {} })); });
test.after(() => {
  board.setAnchorer(null); board.setRunner(null); board.setSpawner(null);
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

test('kosmos#9985: the instrument: this launch\'s anchor follows LOCALAPPDATA and is not the task\'s', () => {
  assert.equal(OURS.toLowerCase(), (LOCAL + '\\Kosmos\\runtime').toLowerCase());
  assert.notEqual(OURS.toLowerCase(), OTHER.toLowerCase());
});

test('kosmos#9985: a task running ANOTHER anchor\'s board that is still on disk is left as it is (the measured case)', () => {
  const { out, created } = ensure(xmlRunning(OTHER + '\\node.exe', OTHER_BOOT), [OTHER_BOOT]);
  assert.equal(out.action, 'left-elsewhere', JSON.stringify(out));
  assert.equal(out.ok, true);
  assert.deepEqual(created, [], 'the person\'s board or watchdog task was re-registered from another anchor');
  assert.equal(out.watchdog, undefined, 'a watchdog was set up for a task this boot did not register');
  assert.ok(out.because.includes(OTHER) && out.because.includes(OURS), 'the sentence does not name both folders: ' + out.because);
});

test('kosmos#9985: the same task is refreshed when its anchor is gone (that board can no longer start)', () => {
  const { out, created } = ensure(xmlRunning(OTHER + '\\node.exe', OTHER_BOOT), []);
  assert.equal(out.action, 'refreshed', JSON.stringify(out));
  assert.ok(created.some((c) => /\/TN Kosmos\\board \/XML/.test(c)), 'the board task was not refreshed: ' + JSON.stringify(created));
});

test('kosmos#9985 (control): a task running THIS anchor\'s board is refreshed, as after every update, in any spelling', () => {
  for (const boot of [OURS_BOOT, OURS_BOOT.toUpperCase()]) {
    const { out, created } = ensure(xmlRunning(OURS + '\\node.exe', boot), [OTHER_BOOT, OURS_BOOT]);
    assert.equal(out.action, 'refreshed', boot + ': ' + JSON.stringify(out));
    assert.ok(created.some((c) => /\/TN Kosmos\\board \/XML/.test(c)), 'the board task was not refreshed for ' + boot);
  }
});

test('kosmos#9985 (control): a task that runs no anchored board-boot.js (an older layout) is refreshed as before', () => {
  const { out, created } = ensure(xmlRunning('C:\\old\\node.exe', 'C:\\old\\app\\server.js'), [OTHER_BOOT]);
  assert.equal(out.action, 'refreshed', JSON.stringify(out));
  assert.ok(created.length > 0);
});

test('kosmos#9985: a launch that cannot be handed off says why: the hand-off needs a task just registered or refreshed', () => {
  const src = fs.readFileSync(nodePath.join(__dirname, 'win32handoff.js'), 'utf8');
  assert.match(src, /if \(!e \|\| !e\.ok \|\| \(e\.action !== 'registered' && e\.action !== 'refreshed'\)\)/, 'the hand-off now hands off to a task this boot left alone');
  const server = fs.readFileSync(nodePath.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(server, /else if \(r\.action === 'left-elsewhere'\) \{[\s\S]{0,400}?process\.stdout\.write\(`\$\{r\.because\}\.\\n`\);/, 'the boot does not say it left the startup job alone');
});
