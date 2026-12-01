'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#9557: a SANDBOXED board (its own AGENT_WORKFORCE_DATA) acts on the machine-wide `Kosmos\board` and
 * `Kosmos\board-watchdog` tasks only if it created them: their line runs THIS sandbox's anchored board-boot.js /
 * board-watchdog.js (win32job.foreignTaskRefusal, #9549's rule). MEASURED on the Windows box on 11-30: a throwaway board
 * started from the installed app re-registered the person's real board and watchdog at boot (ensureInstalled ->
 * install / installWatchdog). Every arm runs against a STAND-IN schtasks; nothing here can reach Task Scheduler.
 *
 *   node --test engine/win32board.sandbox-9557.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');
const board = require('./win32board');
const job = require('./win32job');

const REAL_RT = 'C:\\Users\\person\\AppData\\Local\\Kosmos\\runtime\\';
const MUTATING = new Set(['/Change', '/End', '/Run', '/Delete', '/Create']);
const ENV = { USERNAME: 'person', USERDOMAIN: 'BOX' };

let savedData;
let sandboxDir;
test.beforeEach(() => {
  savedData = process.env.AGENT_WORKFORCE_DATA;
  sandboxDir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'sbx9557-'));
  process.env.AGENT_WORKFORCE_DATA = sandboxDir;
  board.setAnchorer(() => ({ ok: true, node: nodePath.join(sandboxDir, 'node.exe'), boot: nodePath.join(sandboxDir, 'supervisor-boot.js'), dir: sandboxDir }));
});
test.afterEach(() => {
  if (savedData === undefined) delete process.env.AGENT_WORKFORCE_DATA; else process.env.AGENT_WORKFORCE_DATA = savedData;
  board.setRunner(null);
  board.setAnchorer(null);
  board.setSandboxGuard(false);
});

function xmlRunning(node, file) {
  return '<Task><Settings><Enabled>true</Enabled></Settings><Actions Context="Author"><Exec><Command>C:\\windows\\System32\\conhost.exe</Command>'
    + '<Arguments>--headless &quot;' + node + '&quot; &quot;' + file + '&quot;</Arguments></Exec></Actions></Task>';
}
/* A stand-in schtasks whose /XML answers per task path from `tasks` (null = no such task); every call recorded. */
function standIn(tasks) {
  const calls = [];
  board.setRunner((args) => {
    calls.push(args);
    if (args[0] === '/Query' && args.includes('/XML')) {
      const tn = args[args.indexOf('/TN') + 1];
      const x = tasks[tn];
      return x ? { ok: true, out: x } : { ok: false, out: 'ERROR: The system cannot find the file specified.' };
    }
    return { ok: true, out: 'SUCCESS' };
  });
  return calls;
}
const mutated = (calls) => calls.filter((a) => MUTATING.has(a[0]));
const REAL = {
  'Kosmos\\board': xmlRunning(REAL_RT + 'node.exe', REAL_RT + 'board-boot.js'),
  'Kosmos\\board-watchdog': xmlRunning(REAL_RT + 'node.exe', REAL_RT + 'board-watchdog.js'),
};

test("#9557: a sandboxed board refuses every act on the person's REAL board task, and says why", () => {
  board.setSandboxGuard(true);
  const calls = standIn(REAL);
  for (const act of ['disable', 'enable', 'end', 'runNow']) {
    const r = board[act]();
    assert.equal(r.ok, false, act + ' went ahead on the real board task');
    assert.equal(r.refused, 'sandbox', act);
    assert.match(r.because, /did not create the startup job Kosmos\\board \(it runs another Kosmos's board\)/, act);
  }
  const rm = board.remove({ platform: 'win32', env: ENV });
  assert.equal(rm.refused, 'sandbox');
  assert.equal(rm.boardRemoved, false);
  assert.deepEqual(mutated(calls), [], 'a mutating command reached schtasks: ' + JSON.stringify(mutated(calls)));
});

/* The measured incident's own path: the boot of a board started from an installed build (bundleRoot set) with a sandbox
   data root, the person's board task registered and switched on. Before #9557, registerOrLeaveBoardTask refreshed it
   (`/Create /F Kosmos\board`) and withWatchdog then re-created the watchdog (`/Create /F Kosmos\board-watchdog`). */
test('#9557: the boot (ensureInstalled) of a sandboxed installed build no longer refreshes the real board or watchdog', () => {
  board.setSandboxGuard(true);
  const calls = [];
  board.setRunner((args) => {
    calls.push(args);
    const tn = args.includes('/TN') ? args[args.indexOf('/TN') + 1] : null;
    if (args[0] === '/Query' && args.includes('/XML')) return REAL[tn] ? { ok: true, out: REAL[tn] } : { ok: false, out: 'ERROR: The system cannot find the file specified.' };
    if (args[0] === '/Query' && tn) return { ok: true, out: 'TaskName:    \\' + tn + '\r\nStatus:      Running\r\n' };
    if (args[0] === '/Query') return { ok: true, out: Object.keys(REAL).map((t) => '"\\' + t + '","N/A","Running"').join('\r\n') + '\r\n' };
    return { ok: true, out: 'SUCCESS' };
  });
  const out = board.ensureInstalled({ platform: 'win32', root: sandboxDir, exists: () => true, env: ENV });
  assert.notEqual(out.action, 'refreshed', 'the boot refreshed the real board task: ' + JSON.stringify(out));
  assert.match(String(out.because || ''), /did not create the startup job Kosmos\\board/, JSON.stringify(out));
  assert.deepEqual(mutated(calls), [], 'a /Create reached schtasks during the boot: ' + JSON.stringify(mutated(calls)));
  // And the watchdog's own removal is refused too.
  assert.equal(board.removeWatchdog().refused, 'sandbox');
});

test("#9557: control: a sandboxed board DOES act on its own board task (its line runs this sandbox's board-boot.js)", () => {
  board.setSandboxGuard(true);
  const mine = job.sandboxAnchoredPath('board-boot.js');
  const mineWatch = job.sandboxAnchoredPath('board-watchdog.js');
  const calls = standIn({ 'Kosmos\\board': xmlRunning('x\\node.exe', mine), 'Kosmos\\board-watchdog': xmlRunning('x\\node.exe', mineWatch) });
  for (const act of ['disable', 'enable', 'end', 'runNow']) assert.equal(board[act]().ok, true, act + ' was refused on its own task');
  assert.equal(board.removeWatchdog().ok, true);
  assert.deepEqual(mutated(calls).map((a) => a[0]), ['/Change', '/Change', '/End', '/Run', '/Delete']);
});

test('#9557: control: where there is no board task yet, a sandboxed board may register its own', () => {
  board.setSandboxGuard(true);
  const calls = standIn({});
  const r = board.install({ platform: 'win32', env: ENV });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(mutated(calls).filter((a) => a[0] === '/Create').length, 1);
});

test('#9557: control: the product (no sandbox) acts as before, with no extra read', () => {
  delete process.env.AGENT_WORKFORCE_DATA;
  board.setSandboxGuard(true);
  const calls = standIn(REAL);
  assert.equal(board.disable().ok, true);
  assert.deepEqual(calls.map((a) => a[0]), ['/Change'], 'the product made a read it never made before: ' + JSON.stringify(calls));
});

test('#9557: with the guard off (a stand-in runner), the other suites keep the commands they pin', () => {
  const calls = standIn(REAL);
  assert.equal(board.disable().ok, true);
  assert.deepEqual(calls.map((a) => a[0]), ['/Change']);
});
