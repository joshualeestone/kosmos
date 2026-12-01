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
/* The boot's env carries the sandbox's own roots, as a sandboxed board's process env does: without them the anchor (and
   the claim file read from it) would resolve to THIS computer's real one. */
const sandboxEnv = () => ({ ...ENV, ...(process.env.AGENT_WORKFORCE_DATA ? { AGENT_WORKFORCE_DATA: process.env.AGENT_WORKFORCE_DATA } : {}),
  ...(process.env.AGENT_WORKFORCE_HOME ? { AGENT_WORKFORCE_HOME: process.env.AGENT_WORKFORCE_HOME } : {}) });
const KOSMOS_MANIFEST = () => ({ product: 'kosmos', platform: 'win32' });

let savedData;
let savedHomeRoot;
let sandboxDir;
test.beforeEach(() => {
  savedData = process.env.AGENT_WORKFORCE_DATA;
  /* #9557: HOME alone (any but the account's own home) is a sandbox too, and the release cut runs this suite with AGENT_WORKFORCE_HOME set: take it out,
     or the "product (no sandbox)" controls below are not one (red in the 0.8.41 cut, green in CI). */
  savedHomeRoot = process.env.AGENT_WORKFORCE_HOME;
  delete process.env.AGENT_WORKFORCE_HOME;
  sandboxDir = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'sbx9557-'));
  process.env.AGENT_WORKFORCE_DATA = sandboxDir;
  board.setAnchorer(() => ({ ok: true, node: nodePath.join(sandboxDir, 'node.exe'), boot: nodePath.join(sandboxDir, 'supervisor-boot.js'), dir: sandboxDir }));
});
test.afterEach(() => {
  if (savedData === undefined) delete process.env.AGENT_WORKFORCE_DATA; else process.env.AGENT_WORKFORCE_DATA = savedData;
  if (savedHomeRoot === undefined) delete process.env.AGENT_WORKFORCE_HOME; else process.env.AGENT_WORKFORCE_HOME = savedHomeRoot;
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
  const rm = board.remove({ platform: 'win32', env: sandboxEnv() });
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
  const out = board.ensureInstalled({ platform: 'win32', root: sandboxDir, exists: () => true, env: sandboxEnv(), readManifest: KOSMOS_MANIFEST });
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

/* A stand-in schtasks that keeps what /Create registers (the XML install REALLY wrote) and answers every read the boot
   makes from it: /XML, the per-task status query, and the machine's whole list. */
function livingStandIn(tasks) {
  const calls = [];
  board.setRunner((args) => {
    calls.push(args);
    const tn = args.includes('/TN') ? args[args.indexOf('/TN') + 1] : null;
    if (args[0] === '/Create') { tasks[tn] = fs.readFileSync(args[args.indexOf('/XML') + 1], 'utf16le').replace(/^﻿/, ''); return { ok: true, out: 'SUCCESS' }; }
    if (args[0] === '/Query' && args.includes('/XML')) return tasks[tn] ? { ok: true, out: tasks[tn] } : { ok: false, out: 'ERROR: The system cannot find the file specified.' };
    if (args[0] === '/Query' && tn) return tasks[tn] ? { ok: true, out: 'TaskName:    \\' + tn + '\r\nStatus:      Ready\r\n' } : { ok: false, out: 'ERROR: The system cannot find the file specified.' };
    if (args[0] === '/Query') return { ok: true, out: Object.keys(tasks).map((t) => '"\\' + t + '","N/A","Ready"').join('\r\n') + '\r\n"\\Microsoft\\x","N/A","Ready"\r\n' };
    return { ok: true, out: 'SUCCESS' };
  });
  return calls;
}

/* Review 1, W2: the board's and the watchdog's names are the person's singletons. Registered by a sandbox while missing,
   the task would start THIS sandbox's board at the person's next sign-in, and their own next boot would refresh it as
   theirs. So a sandbox registers neither, and writes no startup shim on the way to that answer. */
test('#9557: where the board task is missing, a sandboxed board does not register it (nor the watchdog), and writes no shim', () => {
  board.setSandboxGuard(true);
  let anchored = 0;
  board.setAnchorer(() => { anchored += 1; return { ok: true, node: nodePath.join(sandboxDir, 'node.exe'), dir: sandboxDir }; });
  const calls = livingStandIn({});
  const r = board.install({ platform: 'win32', env: sandboxEnv() });
  assert.equal(r.refused, 'sandbox', JSON.stringify(r));
  assert.match(r.because, /does not register the startup job Kosmos\\board/);
  assert.equal(anchored, 0, 'install anchored before its refusal');
  const out = board.ensureInstalled({ platform: 'win32', root: sandboxDir, exists: () => true, env: sandboxEnv(), readManifest: KOSMOS_MANIFEST });
  assert.notEqual(out.action, 'registered', JSON.stringify(out));
  assert.deepEqual(mutated(calls), [], 'a sandbox registered the person\'s missing board or watchdog task');
  assert.equal(fs.existsSync(nodePath.join(sandboxDir, 'board-boot.js')), false, 'the boot shim was written before the refusal');
  assert.equal(fs.existsSync(nodePath.join(sandboxDir, 'board-watchdog.js')), false, 'the watchdog shim was written');
});

/* Review 1, W1: a sandbox isolated by AGENT_WORKFORCE_HOME alone has the PERSON's anchor, so anchoring or writing a
   startup file there rewrites the person's real pointer and shims. Its boot must stop before any of that, and say why. */
test('#9557: a HOME-only sandbox\'s boot writes nothing to the anchor: no anchoring, no shim, no task, with a sentence', () => {
  const savedHome = process.env.AGENT_WORKFORCE_HOME;
  delete process.env.AGENT_WORKFORCE_DATA;
  process.env.AGENT_WORKFORCE_HOME = sandboxDir;
  try {
    board.setSandboxGuard(true);
    assert.equal(job.sandboxAnchoredPath('board-boot.js'), '', 'control: HOME alone is the fail-closed case');
    let anchored = 0;
    board.setAnchorer(() => { anchored += 1; return { ok: true, node: nodePath.join(sandboxDir, 'node.exe'), dir: sandboxDir }; });
    const calls = livingStandIn({ ...REAL });
    const out = board.ensureInstalled({ platform: 'win32', root: sandboxDir, exists: () => true, env: sandboxEnv(), readManifest: KOSMOS_MANIFEST });
    assert.equal(anchored, 0, 'HOME-only anchored the person\'s startup files: ' + JSON.stringify(out));
    assert.equal(out.anchor && out.anchor.refused, 'sandbox', JSON.stringify(out));
    assert.match(out.anchor.because, /cannot be told from the person's own/);
    assert.equal(fs.existsSync(nodePath.join(sandboxDir, 'board-boot.js')), false, 'HOME-only wrote the boot shim');
    assert.equal(fs.existsSync(nodePath.join(sandboxDir, 'board-watchdog.js')), false, 'HOME-only wrote the watchdog shim');
    assert.deepEqual(mutated(calls), []);
    const d = board.disable();
    assert.equal(d.refused, 'sandbox');
    assert.match(d.because, /cannot tell its own startup job from the person's/, 'the HOME-only sentence says what is really unknown');
  } finally {
    if (savedHome === undefined) delete process.env.AGENT_WORKFORCE_HOME; else process.env.AGENT_WORKFORCE_HOME = savedHome;
  }
});

/* Review 1, CONVENTION: the own-task control above builds its expected path with the guard's own calculation. This one
   round-trips the XML the boot REALLY writes: registered with the guard off (a task a sandbox registered before this
   rule), then refreshed by a guarded boot after the sandbox's DATA is spelled differently (case, a trailing backslash).
   Windows only: install writes the task line with the platform's own path.join while the guard's expected path uses
   path.win32 (as Windows does), so off Windows the two can never match, and the anchor folder would be made as one
   folder whose name holds backslashes. */
const ROUND_TRIP_SKIP = process.platform !== 'win32' && 'Windows only: the task line is joined with the platform\'s own path, the guard\'s with path.win32';
test('#9557: control, round trip: board and watchdog tasks holding the XML the boot writes are the sandbox\'s own, however DATA is spelled', { skip: ROUND_TRIP_SKIP }, () => {
  const anchorAt = nodePath.win32.dirname(job.sandboxAnchoredPath('board-boot.js'));
  fs.mkdirSync(anchorAt, { recursive: true });
  board.setAnchorer(() => ({ ok: true, node: nodePath.join(anchorAt, 'node.exe'), dir: anchorAt }));
  const tasks = {};
  const calls = livingStandIn(tasks);
  const first = board.ensureInstalled({ platform: 'win32', root: sandboxDir, exists: () => true, env: sandboxEnv(), readManifest: KOSMOS_MANIFEST });   // guard off
  assert.equal(first.action, 'registered', JSON.stringify(first));
  assert.equal(first.watchdog && first.watchdog.ok, true, JSON.stringify(first));
  process.env.AGENT_WORKFORCE_DATA = sandboxDir.toUpperCase() + '\\';
  board.setSandboxGuard(true);
  calls.length = 0;
  const again = board.ensureInstalled({ platform: 'win32', root: sandboxDir, exists: () => true, env: sandboxEnv(), readManifest: KOSMOS_MANIFEST });
  assert.equal(again.action, 'refreshed', 'its own board task was refused: ' + JSON.stringify(again));
  assert.equal(again.watchdog && again.watchdog.ok, true, 'its own watchdog task was refused: ' + JSON.stringify(again));
  assert.equal(mutated(calls).filter((a) => a[0] === '/Create').length, 2);
  for (const act of ['disable', 'enable', 'end', 'runNow']) assert.equal(board[act]().ok, true, act + ' was refused on its own task');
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
