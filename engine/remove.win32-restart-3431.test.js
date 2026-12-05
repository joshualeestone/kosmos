'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * #3431 + #6183: the win32 restart path VERIFIES the supervisor came up, and (as of #6183) runs
 * its commands as ASYNC STEPS so an account-move restart does not block the board thread.
 *
 * 🛑 WHY THIS FILE EXISTS. `remove.js`'s restart confirms, after /End+/Run, that the agent is really
 * back. On the Mac that is a `launchctl print` "loaded" probe (#3418, Nora). On Windows the
 * confirmation used to be `win32job.status().registered`, which proves only that the TASK EXISTS -- a
 * /Run that returned ok but whose supervisor never started would still register as loaded, the win32
 * shape of Nora. The restart reads a genuine liveness signal (win32streamstate.liveIdentity) instead,
 * polled with a timeout and discriminated against a pre-restart baseline.
 *
 * 🔑 #6183: the restart acts are now STEPS. `jobOps('win32').steps` (endSteps/startSteps/runningSteps)
 * and `sessionOps('win32').endSteps` yield each schtasks/taskkill call to remove.js's run()/runAsync,
 * so the async driver runs the restart off the board's thread. The schtasks /End, /Run and the taskkill
 * therefore route through remove.js's runner (recorded via remove.setRunner / remove.setAsyncRunner),
 * NOT through win32job's/win32stop's own seams. win32job.run() still serves /Query (win32job.status),
 * so a job runner answers that; the liveness signal stays on win32job.setLiveness. The runningSteps poll
 * yields { sleep } between in-generator state-file reads, so the sync sleep seam no longer advances the
 * clock -- the fake clock below advances `now` itself.
 *
 *   node --test engine/remove.win32-restart-3431.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const nodePath = require('node:path');

// ⚠️ SANDBOX BEFORE REQUIRING, every root this path writes to. remove.js STOPS
// agents and win32streamstate + disruption keep files under AGENT_WORKFORCE_DATA;
// an unsandboxed run would touch the live fleet's state on this box.
const SANDBOX = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'remove-win32-restart-3431-'));
process.env.AGENT_WORKFORCE_WORKERS = nodePath.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_CLAUDE_CONFIG = nodePath.join(SANDBOX, 'claude.json');
process.env.AGENT_WORKFORCE_LAUNCH = nodePath.join(SANDBOX, 'LaunchAgents');
process.env.AGENT_WORKFORCE_DATA = nodePath.join(SANDBOX, 'support');
process.on('exit', () => {
  try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch { /* best effort */ }
});

const remove = require('./remove');
const job = require('./win32job');
const stop = require('./win32stop');
const streamstate = require('./win32streamstate');
const status = require('./status');
const disruption = require('./disruption');
const fleet = require('../test-support/fleet');

/* #6183: the restart's commands (schtasks /End, /Run; taskkill) now route through remove.js's run() --
   the win32 steps yield { exec }, answered by remove's runner -- so record them THERE. win32job.run()
   still serves /Query (win32job.status), so keep a job runner that answers it. remove's runner returns
   the { ok, stdout } shape; the win32 steps normalize it to { ok, out } via win32StepResult. Returns the
   remove-runner call log (each as "file arg arg ..."). */
function recordRemote() {
  const calls = [];
  remove.setRunner((file, args) => { calls.push([file].concat(args).join(' ')); return { ok: true, stdout: '' }; });
  job.setRunner((args) => (args.includes('/Query') ? { ok: true, out: 'TaskName: Kosmos\\agent-x\nStatus: Ready' } : { ok: true, out: '' }));
  return calls;
}

/** The board sees a live, ours-tied session under this name. */
function boardShowsLive(name) {
  status.setPaneSource(() => fleet.line({ session: name, claim: name, title: '✳ Claude Code' }));
}

/* The session close READS: resolve finds a live session; the look-again says it is gone. The taskkill
   itself now goes through remove's runner (recorded above), not stop.setRunner. */
function killReads(name) {
  stop.setLive(() => new Map([[name, { sessionId: 'gone', pid: 4242, status: 'busy' }]]));
  stop.setAlive(() => false);
}

/** Write a REAL pre-restart baseline state file, the way the supervisor would. */
function writeBaseline(name, pid, sessionId) {
  streamstate.publisher(name).started(pid, sessionId);
  const id = streamstate.liveIdentity(name);
  assert.deepEqual(id, { pid, sessionId }, 'control: the baseline state file was not written');
}

/* #6183: runningSteps yields { sleep } between polls (answered by the driver), so the sync sleep seam no
   longer advances the clock. Make `now` jump a full deadline on its SECOND read, so a never-live poll
   gives up at once with no real sleep, while an already-live poll still returns on its first read (which
   happens before the deadline is ever consulted). */
function fastDeadlineClock() {
  let t = 0;
  job.setRunningClock(() => { const v = t; t += 20000; return v; });
}

/* A bounded synchronous block, standing in for execFileSync's blocking time, for the sync-control test. */
function blockMs(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, ms | 0)); } catch { /* no SAB */ }
}

/* Drive a win32 step generator synchronously, collecting the exec specs it yields and feeding each the
   given answer; a { sleep } yield (the board-freeing wait) is counted and continued. Returns the
   generator's return value, the exec specs sent, and how many sleeps it yielded. */
function driveWin32(gen, answerExec) {
  const sent = [];
  let sleeps = 0;
  let res = gen.next();
  while (!res.done) {
    if (res.value && res.value.sleep !== undefined) { sleeps += 1; res = gen.next(); continue; }
    assert.ok(res.value && Array.isArray(res.value.exec), 'a win32 step yielded neither exec nor sleep: ' + JSON.stringify(res.value));
    sent.push(res.value.exec);
    res = gen.next(answerExec(res.value.exec));
  }
  return { ret: res.value, sent, sleeps };
}

function reset(name) {
  job.setRunner(null);            // also clears the liveness + clock seams
  remove.setRunner(null); remove.setAsyncRunner(null); remove.setDryRun(true);
  stop.setLive(null); stop.setRunner(null); stop.setAlive(null);
  status.setPaneSource(null);
  if (name) disruption.clear(name);
}

test.after(() => reset(null));

test('#3431 (a) happy live restart: RESTARTED, /End before /Run through the async-capable runner, and a real liveness check', () => {
  const name = 'winlive';
  const calls = recordRemote();
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');                 // beforeRestart reads this real file
  const seen = [];
  job.setLiveness((n) => { seen.push(n); return { pid: process.pid, sessionId: 'new' }; }); // alive, new session
  fastDeadlineClock();
  remove.setDryRun(false);
  try {
    const out = remove.restart(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);

    const endAt = calls.findIndex((c) => /schtasks.*\/End\b/.test(c));
    const runAt = calls.findIndex((c) => /schtasks.*\/Run\b/.test(c));
    assert.ok(endAt >= 0 && runAt >= 0, 'both /End and /Run ran through remove.js run(): ' + JSON.stringify(calls));
    assert.ok(endAt < runAt, '/End must precede /Run: ' + JSON.stringify(calls));

    assert.ok(seen.includes(name), 'the loaded step never consulted the liveness signal');
    assert.doesNotMatch(out.because, /is running|is back\b/,
      'the verdict claims the agent is up when only its window is coming back');
  } finally {
    reset(name);
  }
});

test('#3431 (b) the win32 Nora: /Run ok but the supervisor never comes up -> PARTIAL, not a false RESTARTED', () => {
  const name = 'winnora';
  recordRemote();
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');
  job.setLiveness(() => null);                     // the supervisor never writes a live identity
  fastDeadlineClock();
  remove.setDryRun(false);
  try {
    /* THE OLD SIGNAL WOULD HAVE PASSED: the task stays registered throughout. */
    assert.equal(job.status(name).registered, true,
      'control: the pre-#3431 signal (task registration) reads as loaded here');

    const out = remove.restart(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /supervisor never came up/,
      'it must say the supervisor never came up, not borrow the Mac launchd wording');
    assert.doesNotMatch(out.because, /starting|is back\b/,
      'it claims the agent is coming back when its supervisor never started');
    /* #2019 seam: a down agent must not be left marked restarting. */
    assert.ok(!disruption.active(name),
      'a failed restart left the agent marked restarting');
  } finally {
    reset(name);
  }
});

test('#3431 (c) fromDead happy: no baseline, a live identity appears after /Run -> RESTARTED, "starting" not "again"', () => {
  const name = 'windead';
  const calls = recordRemote();
  status.setPaneSource(() => '');                  // FOUND.NONE: a task, but nothing running
  // No baseline file: beforeRestart reads null, the fully-dead start.
  assert.equal(streamstate.liveIdentity(name), null, 'control: there must be no baseline for a dead agent');
  job.setLiveness(() => ({ pid: process.pid, sessionId: 'fresh' }));
  fastDeadlineClock();
  remove.setDryRun(false);
  try {
    const out = remove.restart(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
    assert.match(out.because, /starting/, 'a started dead agent should read as starting');
    assert.doesNotMatch(out.because, /starting again|again\b/,
      'a never-run agent must not be told it is starting AGAIN');
    // Nothing to close on a dead agent: no /End was needed before /Run.
    assert.ok(calls.some((c) => /schtasks.*\/Run\b/.test(c)), 'it never ran the task');
  } finally {
    reset(name);
  }
});

test('#3431 (d) stale-file guard: the dying supervisor\'s leftover identity is NOT accepted -> PARTIAL', () => {
  const name = 'winstale';
  recordRemote();
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');
  // The fake keeps returning the SAME identity the baseline held: a leftover file,
  // not evidence a new supervisor came up.
  job.setLiveness(() => ({ pid: 100, sessionId: 'old' }));
  fastDeadlineClock();
  remove.setDryRun(false);
  try {
    const out = remove.restart(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /supervisor never came up/,
      'a leftover state file matching the pre-restart baseline must not read as a live restart');
    assert.ok(!disruption.active(name), 'a failed restart left the agent marked restarting');
  } finally {
    reset(name);
  }
});

test('#6183: an async win32 restart sends every schtasks/taskkill through the async runner, never the synchronous one', async () => {
  const name = 'winasync';
  const syncCalls = [], asyncCalls = [];
  remove.setRunner((file, args) => { syncCalls.push([file].concat(args).join(' ')); return { ok: false, code: 99 }; }); // the blocking runner: must never be asked
  remove.setAsyncRunner(async (file, args) => { asyncCalls.push([file].concat(args).join(' ')); return { ok: true, stdout: '' }; });
  job.setRunner((args) => (args.includes('/Query') ? { ok: true, out: 'Status: Ready' } : { ok: true, out: '' }));
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');
  job.setLiveness(() => ({ pid: process.pid, sessionId: 'new' }));
  fastDeadlineClock();
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
    // The proof the board does not freeze is ROUTING: a restart command holds the board only by going
    // through the synchronous runner, so an empty syncCalls is a deterministic proof none ran inline.
    assert.deepEqual(syncCalls, [], 'a restart command went through the blocking runner: ' + JSON.stringify(syncCalls));
    assert.ok(asyncCalls.some((c) => /taskkill/.test(c)), 'the session close did not go through the async runner: ' + JSON.stringify(asyncCalls));
    const endAt = asyncCalls.findIndex((c) => /schtasks.*\/End\b/.test(c));
    const runAt = asyncCalls.findIndex((c) => /schtasks.*\/Run\b/.test(c));
    assert.ok(endAt >= 0 && runAt >= 0 && endAt < runAt, 'the restart acts did not all run async, /End before /Run: ' + JSON.stringify(asyncCalls));
  } finally {
    reset(name);
  }
});

test('#6183: during an async win32 restart the board keeps turning while the liveness poll waits (a {sleep} is answered by a timer)', async () => {
  const name = 'winwait';
  const syncCalls = [];
  remove.setRunner((file, args) => { syncCalls.push([file].concat(args).join(' ')); return { ok: false, code: 99 }; }); // must never be asked
  remove.setAsyncRunner(async () => ({ ok: true, stdout: '' }));
  job.setRunner((args) => (args.includes('/Query') ? { ok: true, out: 'Status: Ready' } : { ok: true, out: '' }));
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');
  // The supervisor comes up only on the SECOND liveness read, so runningSteps yields one { sleep } (the 250 ms
  // default). NO fake clock here: real time passes, and under the async driver that wait is a setTimeout, so the
  // board thread is free during it. A 5 ms interval must therefore fire while the restart is in flight.
  let polls = 0;
  job.setLiveness(() => (++polls >= 2 ? { pid: process.pid, sessionId: 'new' } : null));
  remove.setDryRun(false);
  let fired = 0;
  const iv = setInterval(() => { fired++; }, 5);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    clearInterval(iv);
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
    assert.deepEqual(syncCalls, [], 'a command went through the blocking runner: ' + JSON.stringify(syncCalls));
    assert.ok(polls >= 2, 'the liveness poll must have waited at least one interval (polls=' + polls + ')');
    assert.ok(fired > 0, 'the board thread did not turn during the async restart: a { sleep } was not answered by a timer');
  } finally {
    clearInterval(iv);
    reset(name);
  }
});

test('#6183 control: a synchronous win32 restart holds the board for the whole of its commands', () => {
  const name = 'winsync';
  remove.setRunner((file, args) => { blockMs(25); return { ok: true, stdout: '' }; }); // execFileSync's blocking time, injected
  job.setRunner((args) => (args.includes('/Query') ? { ok: true, out: 'Status: Ready' } : { ok: true, out: '' }));
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');
  job.setLiveness(() => ({ pid: process.pid, sessionId: 'new' }));
  fastDeadlineClock();
  remove.setDryRun(false);
  let fired = 0;
  const iv = setInterval(() => { fired++; }, 5);
  const started = Date.now();
  try {
    const out = remove.restart(name, 'restart', { platform: 'win32', startIfDead: true });
    const took = Date.now() - started;
    clearInterval(iv);
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
    assert.equal(fired, 0, 'a timer fired during a synchronous restart: the board was not actually held');
    assert.ok(took >= 50, 'the sync restart took ' + took + ' ms, too little to show the board was held'); // >= 2 of the 3 x 25 ms commands
  } finally {
    clearInterval(iv);
    reset(name);
  }
});

test('#6183 runningSteps: an already-live pid returns loaded before any sleep (and yields no exec)', () => {
  const r = driveWin32(
    job.runningSteps('a', undefined, { liveIdentity: () => ({ pid: 7, sessionId: 'new' }), isAlive: () => true, now: () => 0 }),
    () => ({}));
  assert.equal(r.ret.ok, true);
  assert.equal(r.sleeps, 0, 'an already-live pid must not yield a sleep');
  assert.equal(r.sent.length, 0, 'the liveness poll is a state-file read, not a command, so it yields no exec');
});

test('#6183 runningSteps: a pid that comes up on the second poll yields exactly one sleep', () => {
  let polls = 0;
  const r = driveWin32(
    job.runningSteps('a', undefined, {
      liveIdentity: () => (++polls >= 2 ? { pid: 7, sessionId: 'new' } : null),
      isAlive: () => true,
      now: () => polls * 1000, // advances, stays under the 12000 ms deadline
    }),
    () => ({}));
  assert.equal(r.ret.ok, true);
  assert.equal(r.sleeps, 1, 'a pid live on the second poll must yield exactly one sleep');
});

test('#6183 runningSteps: a supervisor that never comes up waits, then reports not loaded', () => {
  let t = 0;
  const r = driveWin32(
    job.runningSteps('a', undefined, { liveIdentity: () => null, isAlive: () => false, now: () => { const v = t; t += 5000; return v; }, deadlineMs: 12000 }),
    () => ({}));
  assert.equal(r.ret.ok, false);
  assert.match(r.ret.because, /supervisor did not come up/);
  assert.ok(r.sleeps >= 1, 'it must have waited at least once before giving up');
});

test('#6183 endSteps/startSteps: yield the schtasks command and read a remove-runner result (stdout->out normalized)', () => {
  const uname = job.taskName('a', undefined);
  // A /End whose result is a FAILURE carrying "not running" on stderr is still the end state we wanted.
  const e = driveWin32(job.endSteps('a', undefined), () => ({ ok: false, stderr: 'ERROR: The system cannot ... the task is not running.' }));
  assert.equal(e.ret.ok, true, 'a not-running /End must read as ended (normalized from stderr)');
  assert.deepEqual(e.sent.map((x) => x[0] + ' ' + x[1].join(' ')), ['schtasks.exe /End /TN ' + uname]);
  // A /Run that truly fails is not ok.
  const s = driveWin32(job.startSteps('a', undefined), () => ({ ok: false, stderr: 'ERROR: cannot start' }));
  assert.equal(s.ret.ok, false, 'a failed /Run must not read as started');
  assert.deepEqual(s.sent.map((x) => x[0] + ' ' + x[1].join(' ')), ['schtasks.exe /Run /TN ' + uname]);
});

test('#6183 win32stop.endSteps: resolves the pid (a read), yields ONE taskkill, and finishes via finishKill', () => {
  stop.setLive(() => new Map([['a', { sessionId: 's1', pid: 555 }]]));
  stop.setAlive(() => false);
  try {
    const r = driveWin32(stop.endSteps('a'), (exec) => { assert.equal(exec[0], 'taskkill.exe'); return { ok: true, stdout: '' }; });
    assert.equal(r.ret.ok, true);
    assert.equal(r.sent.length, 1, 'exactly one taskkill is yielded');
    assert.deepEqual(r.sent[0][1], ['/PID', '555', '/T', '/F'], 'the taskkill targets the resolved pid, by pid');
  } finally {
    stop.setLive(null); stop.setAlive(null);
  }
});

test('#6183 win32stop.endSteps: nothing running under the name is the end state, with no taskkill yielded', () => {
  stop.setLive(() => new Map());
  try {
    const r = driveWin32(stop.endSteps('a'), () => { throw new Error('no taskkill should be yielded when nothing is running'); });
    assert.equal(r.ret.ok, true);
    assert.equal(r.ret.already, true);
    assert.equal(r.sent.length, 0);
  } finally {
    stop.setLive(null);
  }
});

test('#6243 win32stop.endSteps: a taskkill that EXITS 128 ("already gone") reads as success on the async arm; the exit code survives win32StepResult', () => {
  stop.setLive(() => new Map([['a', { sessionId: 's1', pid: 4242 }]]));
  stop.setAlive(() => false);   // the look-again confirms it is gone
  try {
    /* stderr is deliberately NON-matching (no "not found" / "no running instance") so this isolates the
       EXIT-CODE branch of finishKill: gone can only come from r.code === 128. If win32StepResult dropped the
       code, gone would be false and the kill would wrongly read as a failure. */
    const r = driveWin32(stop.endSteps('a'), (exec) => {
      assert.equal(exec[0], 'taskkill.exe');
      return { ok: false, code: 128, stderr: 'ERROR: the operation could not be completed.' };
    });
    assert.equal(r.ret.ok, true, 'exit 128 is "already gone", a success, not a failed kill');
    assert.equal(r.sent.length, 1, 'exactly one taskkill is yielded');
  } finally {
    stop.setLive(null); stop.setAlive(null);
  }
});

test('#6243 win32stop.endSteps: a taskkill whose TEXT says "no running instance" reads as already gone on the async arm; stderr survives win32StepResult', () => {
  stop.setLive(() => new Map([['a', { sessionId: 's1', pid: 4242 }]]));
  stop.setAlive(() => false);
  try {
    /* code is 1 (NOT 128), so gone can only come from the message branch, which reads r.out. That proves
       win32StepResult maps the failure's stderr into `out`; if it did not, out would be empty and the kill
       would wrongly read as a failure. */
    const r = driveWin32(stop.endSteps('a'), () => ({ ok: false, code: 1, stderr: 'INFO: No running instance of the task is running.' }));
    assert.equal(r.ret.ok, true, 'the "no running instance" text is treated as already gone');
  } finally {
    stop.setLive(null); stop.setAlive(null);
  }
});

/* kosmos#9403: the two READS an async win32 restart made on the board's thread, outside its steps: the job lookup
   (jobFor -> win32job.status -> schtasks /Query, and again on a failed restart's startableGone) and the session close's
   live read (win32stop.endSteps -> win32live.byName -> `claude agents --json`, execFileSync). The tests above fake the
   live read (stop.setLive) and serve /Query through win32job's sync runner, so neither could see them. Here the REAL
   win32live and win32job readers run; only what starts a process is faked: win32job's runner (schtasks) and
   win32roster.defaultRunAsync (`claude agents --json`). The sync readers are counted: an async restart must call
   neither, and the sync restart (the control) must call both, or the counters could not have seen them. */
function countSyncReads() {
  const live = require('./win32live');
  const roster = require('./win32roster');
  const counts = { status: 0, byName: 0, asyncLive: 0 };
  const real = { status: job.status, byName: live.byName, runAsync: roster.defaultRunAsync, run: roster.defaultRun };
  job.status = (...a) => { counts.status++; return real.status(...a); };
  live.byName = (...a) => { counts.byName++; return real.byName(...a); };
  return { counts, real, live, roster, restore() { job.status = real.status; live.byName = real.byName; roster.defaultRunAsync = real.runAsync; roster.defaultRun = real.run; } };
}
function liveSession(name, roster, opts = {}) {
  const sid = require('node:crypto').randomUUID();
  const rec = require('./win32sessions').record(sid, { name });
  assert.equal(rec && rec.ok !== false, true, 'control: the ownership record was not written: ' + JSON.stringify(rec));
  const agents = [{ sessionId: sid, pid: 4242, status: 'busy', name }];
  roster.defaultRunAsync = (cb) => setImmediate(() => cb(agents, null));   // the `claude agents --json` process, faked
  /* Its sync twin: the control's answer. Under an async restart it THROWS and is counted, so a fallback to the blocking
     read inside byNameAsync cannot pass by getting the same answer (review 2). */
  roster.defaultRun = opts.syncReadForbidden
    ? () => { opts.syncReadForbidden.count += 1; throw new Error('the sync agents read ran during an async restart'); }
    : () => agents;
  return sid;
}

test('#9403: an async win32 restart makes neither the schtasks lookup nor the agents read on the board thread', async () => {
  const name = 'winreads';
  const spy = countSyncReads();
  remove.setRunner(() => ({ ok: false, code: 99 }));   // the blocking command runner: never asked (the #6183 test above)
  remove.setAsyncRunner(async () => ({ ok: true, stdout: '' }));
  job.setRunner((args) => (args.includes('/Query') ? { ok: true, out: 'Status: Ready' } : { ok: true, out: '' }));
  boardShowsLive(name);
  stop.setAlive(() => false);
  const forbid = { count: 0 };
  liveSession(name, spy.roster, { syncReadForbidden: forbid });
  writeBaseline(name, 100, 'old');
  job.setLiveness(() => ({ pid: process.pid, sessionId: 'new' }));
  fastDeadlineClock();
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'account', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
    assert.ok(out.steps.some((s) => /closed its window/.test(s.label) && s.ok), 'the real live read did not find the session to close: ' + JSON.stringify(out.steps));
    assert.equal(spy.counts.status, 0, 'the async restart asked schtasks for the job on the board thread (win32job.status)');
    assert.equal(forbid.count, 0, 'the async restart read `claude agents --json` synchronously (win32roster.defaultRun)');
    assert.equal(spy.counts.byName, 0, 'the async restart read `claude agents --json` on the board thread (win32live.byName)');
  } finally {
    spy.restore();
    reset(name);
  }
});

test('#9403 control: the sync win32 restart still makes both reads synchronously (the counters can see them)', () => {
  const name = 'winreadsync';
  const spy = countSyncReads();
  remove.setRunner(() => ({ ok: true, stdout: '' }));
  job.setRunner((args) => (args.includes('/Query') ? { ok: true, out: 'Status: Ready' } : { ok: true, out: '' }));
  boardShowsLive(name);
  stop.setAlive(() => false);
  liveSession(name, spy.roster);
  writeBaseline(name, 100, 'old');
  job.setLiveness(() => ({ pid: process.pid, sessionId: 'new' }));
  fastDeadlineClock();
  remove.setDryRun(false);
  try {
    const out = remove.restart(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.RESTARTED, out.because);
    assert.ok(spy.counts.status > 0, 'the sync restart never called win32job.status, so the async zero above proves nothing');
    assert.ok(spy.counts.byName > 0, 'the sync restart never called win32live.byName, so the async zero above proves nothing');
  } finally {
    spy.restore();
    reset(name);
  }
});

test('#9403: an async win32 restart that does not come back asks for the task (startableGone) off the board thread too', async () => {
  const name = 'winreadfail';
  const spy = countSyncReads();
  remove.setRunner(() => ({ ok: false, code: 99 }));
  remove.setAsyncRunner(async () => ({ ok: true, stdout: '' }));
  let queries = 0;
  job.setRunner((args) => { if (args.includes('/Query')) { queries++; return { ok: true, out: 'Status: Ready' }; } return { ok: true, out: '' }; });
  boardShowsLive(name);
  stop.setAlive(() => false);
  const forbid = { count: 0 };
  liveSession(name, spy.roster, { syncReadForbidden: forbid });
  writeBaseline(name, 100, 'old');
  job.setLiveness(() => ({ pid: 100, sessionId: 'old' }));   // the old identity stays: the supervisor never comes up
  fastDeadlineClock();
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'account', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.ok(queries >= 2, 'the failed restart did not ask for the task again (startableGone): ' + queries + ' /Query');
    // The task is still there, so the async startableGone must answer "not gone" (review 6: a flipped check passed).
    assert.notEqual(out.cannotStart, true, 'the failed async restart said its task is gone: ' + out.because);
    assert.match(out.because, /supervisor never came up/);
    assert.equal(spy.counts.status, 0, 'the failed async restart asked schtasks on the board thread (startableGone)');
    assert.equal(forbid.count, 0, 'the async restart read `claude agents --json` synchronously (win32roster.defaultRun)');
    assert.equal(spy.counts.byName, 0);
  } finally {
    spy.restore();
    reset(name);
  }
});

/* kosmos#9549: a sandboxed board (this file sets its own AGENT_WORKFORCE_DATA) whose roster offers a REAL agent's
   task. A job runner whose /XML answers with the REAL install's task line (its anchored supervisor-boot.js), and which
   records every schtasks call it is asked to run. */
function realTaskRunner(name) {
  const boot = 'C:\\Users\\person\\AppData\\Local\\Kosmos\\runtime\\supervisor-boot.js';   // the REAL install's shim
  const xml = '<Task><Actions><Exec><Command>conhost.exe</Command><Arguments>--headless &quot;' + boot
    + '&quot; &quot;' + name + '&quot;</Arguments></Exec></Actions></Task>';
  const jobCalls = [];
  job.setRunner((args) => {
    jobCalls.push(args.join(' '));
    if (args.includes('/XML')) return { ok: true, out: xml };
    return args.includes('/Query') ? { ok: true, out: 'TaskName: Kosmos\\agent-' + name + '\nStatus: Ready' } : { ok: true, out: '' };
  });
  return jobCalls;
}
const ACTS = /\/(Change|End|Run|Delete|Create)\b|taskkill/;

/* The restart is refused up front, with the guard's sentence, and no /End or /Run reaches schtasks. */
test('#9549: a sandboxed board refuses to restart a task it did not create, says why, and ends and runs nothing', () => {
  const name = 'winreal';
  const calls = recordRemote();
  boardShowsLive(name);
  killReads(name);
  realTaskRunner(name);
  job.setSandboxGuard(true);
  remove.setDryRun(false);
  try {
    const out = remove.restart(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.REFUSED, out.because);
    assert.equal(out.refusedBy, 'sandbox');
    assert.match(out.because, /sandbox/);
    assert.match(out.because, /Nothing has changed/);
    const acted = calls.filter((c) => /schtasks.*\/(End|Run)\b/.test(c) || /taskkill/.test(c));
    assert.deepEqual(acted, [], 'a refused restart still ended or ran something');
  } finally {
    job.setSandboxGuard(false);
    reset(name);
  }
});

/* review 2: the removal too, the act the card names first (/Change /DISABLE + /End on a real agent). */
test('#9549: a sandboxed board refuses to remove a task it did not create, says why, and changes nothing', () => {
  const name = 'winrealrm';
  const calls = recordRemote();
  boardShowsLive(name);
  killReads(name);
  const jobCalls = realTaskRunner(name);
  job.setSandboxGuard(true);
  remove.setDryRun(false);
  try {
    const out = remove.remove(name, { platform: 'win32' });
    assert.equal(out.outcome, remove.OUTCOME.REFUSED, out.because);
    assert.equal(out.refusedBy, 'sandbox');
    assert.match(out.because, /did not create the startup job KosmosSandbox\\agent-winrealrm/);
    assert.match(out.because, /Nothing has changed/);
    assert.deepEqual(jobCalls.filter((c) => ACTS.test(c)).concat(calls.filter((c) => ACTS.test(c))), [],
      'a refused removal still changed a task or ended a process');
  } finally {
    job.setSandboxGuard(false);
    reset(name);
  }
});

/* review 2: and the put-back. Removed with the guard off (the setup), then put back with it on: refused, nothing enabled
   or run, and the agent is still on the removed list (control: a put-back with the guard off still finds it there). */
test('#9549: a sandboxed board refuses to put back a task it did not create, and the agent stays on the removed list', () => {
  const name = 'winrealrs';
  recordRemote();
  boardShowsLive(name);
  killReads(name);
  remove.setDryRun(false);
  try {
    const removed = remove.remove(name, { platform: 'win32' });
    assert.notEqual(removed.outcome, remove.OUTCOME.REFUSED, 'setup: the removal must go through: ' + removed.because);
    const jobCalls = realTaskRunner(name);
    job.setSandboxGuard(true);
    const out = remove.restore(name, { platform: 'win32' });
    assert.equal(out.outcome, remove.OUTCOME.REFUSED, out.because);
    assert.equal(out.refusedBy, 'sandbox');
    assert.match(out.because, /Nothing has changed/);
    assert.deepEqual(jobCalls.filter((c) => ACTS.test(c)), [], 'a refused put-back still enabled or ran the task');
    job.setSandboxGuard(false);
    const again = remove.restore(name, { platform: 'win32' });
    assert.doesNotMatch(String(again.because || ''), /is not on the removed list/, 'the refused put-back took the agent off the removed list');
  } finally {
    job.setSandboxGuard(false);
    reset(name);
  }
});

/* kosmos#7451: a Windows stop that is refused (the pid the list of running agents gave is the board itself or the
   process that started it) says why, in the removal's and the restart's own answer, not only in the board log. Before
   this the callers kept only whether the stop worked, so the person read a bare "could not". Each has a control: the
   same call with the pid not ours closes the window, so the sentence comes from the refusal and nothing else. */
const OWN_PID = /Kosmos found the wrong program listed for it/;
test('kosmos#7451: a removal whose stop is refused as our own pid says why, and that it MAY still be going', () => {
  const name = 'winownrm';
  recordRemote();
  boardShowsLive(name);
  killReads(name);                                  // the list gives pid 4242
  const killed = [];
  stop.setRunner((args) => { killed.push(args.join(' ')); return { ok: true, out: '' }; });
  stop.setOwnPids(() => [4242]);
  remove.setDryRun(false);
  try {
    const out = remove.remove(name, { platform: 'win32' });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /we could not shut it down, so it may still be going\. Kosmos found the wrong program listed for it and did not close anything; if this keeps happening, restart Kosmos by opening it from the Start menu, or by signing out of Windows and signing back in\./);
    assert.match(out.because, /signing back in\. You can put it back/, 'the reason is its own sentence, then the way back');
    assert.deepEqual(killed, [], 'a refused stop still ran taskkill');
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#7451 control: the same removal with the pid not ours runs the one taskkill and closes the window', () => {
  const name = 'winownrmctl';
  recordRemote();
  boardShowsLive(name);
  killReads(name);
  const killed = [];
  stop.setRunner((args) => { killed.push(args.join(' ')); return { ok: true, out: '' }; });   // the sync close uses win32stop's own runner
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = remove.remove(name, { platform: 'win32' });
    assert.ok((out.steps || []).some((s) => s.label === 'closed its window' && s.ok), JSON.stringify(out));
    assert.deepEqual(killed, ['/PID 4242 /T /F'], 'control: the close ran the one taskkill');
    assert.doesNotMatch(String(out.because || ''), OWN_PID);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#7451: an async restart whose stop is refused as our own pid says why, and changes nothing else', async () => {
  const name = 'winownrs';
  const calls = recordRemote();
  remove.setAsyncRunner(async (file, args) => { calls.push([file].concat(args).join(' ')); return { ok: true, stdout: '' }; });
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => [4242]);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /could not close winownrs's window, so it may still be running the older instructions\. Kosmos found the wrong program listed for it/);
    assert.match(out.because, /signing back in\. \S/, 'the reason is its own sentence, before the restart\'s closing words');
    assert.deepEqual(calls.filter((c) => /taskkill|\/End\b|\/Run\b/.test(c)), [], 'a refused stop still ended or ran something');
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#7451 control: the same async restart with the pid not ours runs the taskkill (gets past the close)', async () => {
  const name = 'winownrsctl';
  const calls = recordRemote();
  remove.setAsyncRunner(async (file, args) => { calls.push([file].concat(args).join(' ')); return { ok: true, stdout: '' }; });
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');
  job.setLiveness(() => ({ pid: process.pid, sessionId: 'new' }));
  fastDeadlineClock();
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.doesNotMatch(String(out.because || ''), OWN_PID);
    assert.ok(calls.some((c) => /taskkill/.test(c)), 'control: the window close ran: ' + JSON.stringify(calls));
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

/* kosmos#7451 review 1: what closeWhy makes of each reason win32stop can give, and of none. */
test('kosmos#7451: closeWhy turns a reason into its own sentence, and drops what adds nothing', () => {
  const w = (because) => remove.closeWhy({ because });
  assert.equal(w(null), '', 'no reason (the Mac) adds nothing');
  assert.equal(w(undefined), '');
  assert.equal(remove.closeWhy(undefined), '', 'no ops at all adds nothing');
  assert.equal(w('we could not check what is running on this computer'), 'We could not check what is running on this computer. ');
  assert.equal(w('Windows would not let us close it'), 'Windows would not let us close it. ');
  assert.equal(w('it was refused (code 5).'), 'It was refused (code 5). ', 'a reason with its own full stop gets no second one');
  assert.equal(w('it was refused (code 5)'), 'It was refused (code 5). ');
});

test('kosmos#7451: a removal whose taskkill fails says what Windows said, not the refusal', () => {
  const name = 'winkillfail';
  recordRemote();
  boardShowsLive(name);
  killReads(name);
  stop.setAlive(() => true);   // still there after the kill
  stop.setRunner(() => ({ ok: false, code: 1, out: 'ERROR: The process with PID 4242 could not be terminated.\nReason: Access is denied.' }));
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = remove.remove(name, { platform: 'win32' });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /so it is still going\. Windows would not let us close it\. You can put it back/);
    assert.doesNotMatch(out.because, /ERROR|PID|Access is denied/, 'taskkill\'s own text reached the person');
    assert.doesNotMatch(out.because, OWN_PID);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});


test('kosmos#7451: a close whose process is still there after the kill says "still going" once, not twice', () => {
  const name = 'winstillthere';
  recordRemote();
  boardShowsLive(name);
  killReads(name);
  stop.setAlive(() => true);
  stop.setRunner(() => ({ ok: true, out: 'SUCCESS: The process with PID 4242 has been terminated.' }));
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = remove.remove(name, { platform: 'win32' });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    // kosmos#10029: one look straight after a kill that said it worked is not proof it survived: "may".
    assert.match(out.because, /so it may still be going\. You can put it back/, 'nothing between "still going" and the way back');
    assert.doesNotMatch(out.because, /still running after we asked/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#7451: an async restart whose taskkill fails says it plainly, never taskkill\'s own text', async () => {
  const name = 'winrskill';
  recordRemote();
  remove.setAsyncRunner(async (file) => (/taskkill/i.test(file)
    ? { ok: false, code: 1, stdout: '', stderr: 'ERROR: The process with PID 4242 could not be terminated.\nReason: Access is denied.' }
    : { ok: true, stdout: '' }));
  boardShowsLive(name);
  killReads(name);
  stop.setAlive(() => true);
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /so it is still running the older instructions\. Windows would not let us close it\. /);
    assert.doesNotMatch(out.because, /ERROR|PID|Access is denied/, 'taskkill\'s own text reached the person');
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#7451: a removal that could not read what is running says it MAY still be going, not that it is', () => {
  const name = 'winunknown';
  recordRemote();
  boardShowsLive(name);
  stop.setLive(() => null);   // the read of running agents failed (an unknown, never "nothing is running")
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = remove.remove(name, { platform: 'win32' });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    // kosmos#10029: no close was tried, so it does not say "could not shut it down".
    assert.match(out.because, /^we stopped winunknown from starting again, but we could not check what is running on this computer, so it may still be going\. You can put it back/);
    assert.doesNotMatch(out.because, /is still going|shut it down/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#7451: an async restart that could not read what is running says it MAY still be running', async () => {
  const name = 'winrsunknown';
  recordRemote();
  remove.setAsyncRunner(async () => ({ ok: true, stdout: '' }));
  boardShowsLive(name);
  stop.setLive(() => null);
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    // kosmos#10029: no close was tried, so it does not say "could not close", and "Nothing was changed" is true.
    assert.match(out.because, /^we could not check what is running on this computer, so winrsunknown may still be running the older instructions\. Nothing was changed\./);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#7451: a taskkill that answers with no reason (a timeout) is not called a refusal, and says MAY', () => {
  const name = 'wintimeout';
  recordRemote();
  boardShowsLive(name);
  killReads(name);
  stop.setAlive(() => true);
  stop.setRunner(() => ({ ok: false, out: 'spawnSync taskkill.exe ETIMEDOUT' }));   // no exit code, no Reason line
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = remove.remove(name, { platform: 'win32' });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /so it may still be going\. We asked Windows to close it and did not get a clear answer\. /);
    assert.doesNotMatch(out.because, /would not let us|ETIMEDOUT/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#7451: with /T, a child refused while our own pid gave no reason is part of it, and MAY', () => {
  const name = 'winchildrefused';
  recordRemote();
  boardShowsLive(name);
  killReads(name);
  stop.setAlive(() => true);
  stop.setRunner(() => ({ ok: false, code: 1, out: 'ERROR: The process with PID 5151 (child process of PID 4242) could not be terminated.\nReason: Access is denied.\nERROR: The process with PID 4242 (child process of PID 77) could not be terminated.' }));
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = remove.remove(name, { platform: 'win32' });
    assert.match(out.because, /so it may still be going\. Windows would not let us close part of it\. /);
    assert.doesNotMatch(out.because, /would not let us close it\b/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#7451: an async restart whose taskkill times out says MAY and no refusal', async () => {
  const name = 'winrstimeout';
  recordRemote();
  remove.setAsyncRunner(async (file) => (/taskkill/i.test(file)
    ? { ok: false, code: null, stdout: '', stderr: 'it did not answer within its time limit' }
    : { ok: true, stdout: '' }));
  boardShowsLive(name);
  killReads(name);
  stop.setAlive(() => true);
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /so it may still be running the older instructions\. We asked Windows to close it and did not get a clear answer\. /);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#7451: a refused close reads as MAY; a close that throws reads as MAY and drops the earlier reason', () => {
  const ops = remove.sessionOps('win32');
  try {
    stop.setLive(() => new Map([['x', { sessionId: 's', pid: 4242 }]]));
    stop.setOwnPids(() => [4242]);
    assert.equal(ops.end('x'), false);
    assert.equal(ops.unsure, true, 'a refused stop never found the agent, so MAY');
    assert.match(ops.because, /Kosmos found the wrong program/);
    stop.setLive(() => { throw new Error('boom'); });
    assert.throws(() => ops.end('x'));
    assert.equal(ops.unsure, true, 'a close that threw still reads as MAY');
    assert.equal(ops.because, null, 'and the earlier reason is gone');
  } finally {
    stop.setOwnPids(null);
    reset(null);
  }
});

test('kosmos#7451: with /T, our pid already gone beside a child refused is part of it and MAY, never a refusal of ours', () => {
  const name = 'winmixedgone';
  recordRemote();
  boardShowsLive(name);
  killReads(name);
  stop.setAlive(() => true);
  stop.setRunner(() => ({ ok: false, code: 1, out: 'ERROR: The process with PID 5151 (child process of PID 4242) could not be terminated.\nReason: Access is denied.\nERROR: The process with PID 4242 (child process of PID 77) could not be terminated.\nReason: There is no running instance of the task.' }));
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = remove.remove(name, { platform: 'win32' });
    assert.match(out.because, /so it may still be going\. Windows would not let us close part of it\. /);
    assert.doesNotMatch(out.because, /is still going|would not let us close it\b/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

/* kosmos#10029: the restart's closing words follow what we know about the close. */
test('kosmos#10029: an async restart whose taskkill gave no clear answer does not say "Nothing was changed"', async () => {
  const name = 'winrsmay';
  recordRemote();
  remove.setAsyncRunner(async (file) => (/taskkill/i.test(file)
    ? { ok: false, code: null, stdout: '', stderr: 'it did not answer within its time limit' }
    : { ok: true, stdout: '' }));
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.ok(out.because.endsWith(remove.RESTART_MAY_HAVE_CLOSED), out.because);
    assert.doesNotMatch(out.because, /Nothing was changed/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#10029 control: a refused own-pid restart closed nothing, so it still says "Nothing was changed"', async () => {
  const name = 'winrsown2';
  recordRemote();
  remove.setAsyncRunner(async () => ({ ok: true, stdout: '' }));
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => [4242]);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.ok(out.because.endsWith(remove.RESTART_CHANGED_NOTHING), out.because);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#10029: a running agent with no usable pid says it is running, not that the list was unread', () => {
  const name = 'winnopid';
  recordRemote();
  boardShowsLive(name);
  stop.setLive(() => new Map([[name, { sessionId: 's', pid: undefined, status: 'busy' }]]));
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = remove.remove(name, { platform: 'win32' });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /we could not shut it down, so it is still going\. We could not find which program on this computer it is\. /);
    assert.doesNotMatch(out.because, /could not check/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#10029: an async restart where only part of its tree was refused does not say "Nothing was changed"', async () => {
  const name = 'winrschild';
  recordRemote();
  remove.setAsyncRunner(async (file) => (/taskkill/i.test(file)
    ? { ok: false, code: 1, stdout: 'SUCCESS: The process with PID 4242 (child process of PID 77) has been terminated.', stderr: 'ERROR: The process with PID 5151 (child process of PID 4242) could not be terminated.\nReason: Access is denied.' }
    : { ok: true, stdout: '' }));
  boardShowsLive(name);
  killReads(name);
  stop.setAlive(() => true);
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /Windows would not let us close part of it\. It may have closed anyway, so restart it again in a moment to be sure it is running\.$/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#10029: an async restart where the kill said it worked but one look still saw it does not say "Nothing was changed"', async () => {
  const name = 'winrsstill';
  recordRemote();
  remove.setAsyncRunner(async () => ({ ok: true, code: 0, stdout: 'SUCCESS: The process with PID 4242 (child process of PID 77) has been terminated.' }));
  boardShowsLive(name);
  killReads(name);
  stop.setAlive(() => true);
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /may still be running the older instructions\. It may have closed anyway, so restart it again in a moment to be sure it is running\.$/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#10029: an async restart of a running agent with no usable pid says it is running', async () => {
  const name = 'winrsnopid';
  recordRemote();
  remove.setAsyncRunner(async () => ({ ok: true, stdout: '' }));
  boardShowsLive(name);
  stop.setLive(() => new Map([[name, { sessionId: 's', pid: undefined, status: 'busy' }]]));
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /so it is still running the older instructions\. We could not find which program on this computer it is\. Nothing was changed\.$/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#10029 control: a restart Windows refused outright closed nothing, so it says "Nothing was changed"', async () => {
  const name = 'winrsrefused';
  recordRemote();
  remove.setAsyncRunner(async (file) => (/taskkill/i.test(file)
    ? { ok: false, code: 1, stdout: '', stderr: 'ERROR: The process with PID 4242 (child process of PID 77) could not be terminated.\nReason: Access is denied.' }
    : { ok: true, stdout: '' }));
  boardShowsLive(name);
  killReads(name);
  stop.setAlive(() => true);
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /is still running the older instructions\. Windows would not let us close it\. Nothing was changed\.$/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

test('kosmos#10029: Windows refused our pid after /T had ended its children: MAY, and not "Nothing was changed"', async () => {
  const name = 'winrspart';
  recordRemote();
  remove.setAsyncRunner(async (file) => (/taskkill/i.test(file)
    ? { ok: false, code: 1, stdout: 'SUCCESS: The process with PID 5151 (child process of PID 4242) has been terminated.', stderr: 'ERROR: The process with PID 4242 (child process of PID 77) could not be terminated.\nReason: Access is denied.' }
    : { ok: true, stdout: '' }));
  boardShowsLive(name);
  killReads(name);
  stop.setAlive(() => true);
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.match(out.because, /may still be running the older instructions\. Windows would not let us close it\. It may have closed anyway/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

/* kosmos#10032: a close that throws once its taskkill has been handed out may have landed, so the restart must not say
   "Nothing was changed". The runner rejecting on the taskkill stands in for any throw from that point on. */
test('kosmos#10032: an async restart whose taskkill throws does not say "Nothing was changed"', async () => {
  const name = 'winrsthrow';
  recordRemote();
  remove.setAsyncRunner(async (file) => {
    if (/taskkill/i.test(file)) throw new Error('the taskkill call failed');
    return { ok: true, stdout: '' };
  });
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');
  stop.setOwnPids(() => []);
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.ok(out.because.endsWith(remove.RESTART_MAY_HAVE_CLOSED), out.because);
    assert.doesNotMatch(out.because, /Nothing was changed/);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});

/* Control: the same throw BEFORE any taskkill (the running-agents read) tried nothing, so "Nothing was changed" stays.
   It throws through the setLive seam, which endSteps calls directly. In production the read is a yielded call answered
   by win32live.byNameAsync, which never rejects (any error resolves null, read as "could not check"), so no throw can
   reach the driver from that step; only the taskkill's can (review 4 of kosmos#10032 checked this). */
test('kosmos#10032 control: a close that throws before its taskkill still says "Nothing was changed"', async () => {
  const name = 'winrsthrow0';
  recordRemote();
  remove.setAsyncRunner(async () => ({ ok: true, stdout: '' }));
  boardShowsLive(name);
  killReads(name);
  writeBaseline(name, 100, 'old');
  stop.setLive(() => { throw new Error('the list could not be read'); });
  remove.setDryRun(false);
  try {
    const out = await remove.restartAsync(name, 'restart', { platform: 'win32', startIfDead: true });
    assert.equal(out.outcome, remove.OUTCOME.PARTIAL, out.because);
    assert.ok(out.because.endsWith(remove.RESTART_CHANGED_NOTHING), out.because);
  } finally {
    stop.setOwnPids(null);
    reset(name);
  }
});
