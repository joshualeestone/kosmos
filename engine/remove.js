'use strict';

/**
 * Removing an agent from Kosmos, and putting it back.
 *
 * ⚠️ REMOVE IS NOT DELETE, and the whole shape of this module follows from
 * that. Removing means: stop it, do not let it come back, and take it off the
 * board. **Nothing on disk is deleted, ever.** The agent's folder, the
 * instructions somebody wrote for it, its log — all untouched. Delete is a
 * different feature and does not exist yet.
 *
 * That makes removal REVERSIBLE, which changes what the screen has to say: no
 * "this cannot be undone", no list of consequences to weigh. The person is
 * deciding whether to see this agent in Kosmos, not whether to destroy it.
 *
 * ⚠️ AND IT WORKS ON EVERY AGENT, including ones another tool created. An
 * earlier version refused those because we had not made them. That is wrong for
 * this product: Kosmos manages a fleet, and a fleet agent it cannot manage is a
 * hole rather than a safeguard. What it does not do is destroy anything of
 * theirs — it stops them, and it can start them again.
 *
 * ⚠️ "EVERY AGENT" IS NOT "EVERY CARD", and the earlier wording of this
 * sentence said the second. The board draws a card for any pane running Claude,
 * including a `tmux new -s notes` somebody opened by hand — and `plan` refuses
 * those, because the board will not vouch that the session belongs to the agent
 * whose name it is filed under. That refusal is right, so the promise narrows
 * to match it rather than the other way round.
 *
 * ⚠️ Which puts the weight on RESTORE actually reversing. Removing an agent
 * another tool created disables a launchd job we did not write, so "reversible
 * by design" is only true if the implementation reverses: the exact label is
 * recorded at removal, and restoring re-enables that label and bootstraps that
 * plist. A remove that cannot cleanly restore is a broken agent, not a
 * reversible one.
 *
 * The mechanism is launchd's own, which is why nothing has to be moved or
 * deleted to make a removal stick:
 *
 *   `bootout`  stops it now, for this login session.
 *   `disable`  keeps it from starting at the next one. Persisted by launchd,
 *              reversed by `enable`, and it touches no files at all.
 *
 * Measured on this machine: `disable` works on a label that is not currently
 * loaded, `print-disabled` reflects it, and `enable` flips it back.
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, execFile } = require('node:child_process');
const create = require('./create');
const launchidentity = require('./launchidentity'); // #1704: this board's Kosmos, and the key separator
const win32job = require('./win32job'); // #570: the Scheduled Task that stands in for a launchd job
const win32stop = require('./win32stop'); // #570: ending the agent process, where a Mac ends a tmux session
const sendertoken = require('./sendertoken'); // #2323: a removed agent's token must stop working
const liveExec = require('./live-execution');
const store = require('./store');
const status = require('./status');
const windowleft = require('./windowleft'); // kosmos#10812: a program that outlives its window
const disruption = require('./disruption');

const OUTCOME = { REMOVED: 'removed', RESTORED: 'restored', RESTARTED: 'restarted', REFUSED: 'refused', PARTIAL: 'partial' };

/**
 * ⚠️ TAKEN FROM THE STORE, not re-derived. `engine/store.js` already owns
 * "where this product keeps its own data", and this module had a verbatim copy
 * of the same conditional. Two derivations of one fact is the defect
 * `engine/status.js` calls the one this codebase has shipped more times than
 * any other; the two agreed today only because nobody had moved the store yet,
 * and the day somebody does, the removed list silently stops being found — a
 * board that quietly un-hides every removed agent, with nothing to explain it.
 */
const REMOVED_FILENAME = 'removed.json';
const REMOVED_FILE = path.join(store.ROOT, REMOVED_FILENAME);

/* ── the runner seam ─────────────────────────────────────────────────────── */

/**
 * ⚠️ The same bidirectional interlock `create` uses, for a stronger reason: a
 * test that reaches the real machine here does not litter it, it STOPS a live
 * agent — and on this machine that includes the ones the operator is talking
 * to. `setDryRun(false)` refuses unless a runner is installed, and clearing the
 * runner re-arms dry-run.
 *
 * ⚠️ #1598: the DEFAULT is now FAIL CLOSED via live-execution. It used to be
 * live (matching `create`), on the reasoning that a dry-run default made the
 * server silently do nothing while reporting success. That failure is real but
 * is now handled where it belongs: production opts in explicitly
 * (`live-execution.allowLiveExecution()`), a missed prod opt-in is LOUD on
 * stderr rather than silent, and a TEST that forgot a seam THROWS rather than
 * dry-running a fiction. The old default carried the opposite failure, worse: a
 * test that forgot to arm dry-run ran live launchctl/tmux against the operator's
 * own fleet.
 */
let DRY_RUN = process.env.AGENT_WORKFORCE_DRY_RUN === '1';
let runner = null;
/* #6173: the async driver's seam, the async twin of `runner`: (file, args, opts) -> Promise of run()'s answer. Unset,
   the async driver uses execFile when commands are live, and `run` itself otherwise (a runner, dry-run, the gate). */
let asyncRunner = null;
function setAsyncRunner(fn) { asyncRunner = fn || null; }

/* #4964: an injected runner also turns the restart's unload wait off (its print would answer "loaded" forever);
   a test that models launchd's unload sets AGENT_WORKFORCE_UNLOAD_WAIT_MS to get it back. */
function setRunner(fn) {
  runner = fn || null;
  if (!runner) DRY_RUN = true;
}
function setDryRun(on) {
  if (!on && !runner) {
    throw new Error('refusing to leave dry-run with no injected runner: this would stop real agents');
  }
  DRY_RUN = Boolean(on);
}

/* Test seam (#1598): back to a clean fail-closed state (no runner, explicit
   dry-run flag off) so a test can exercise the live-execution gate itself. */
function resetForTests() { runner = null; asyncRunner = null; DRY_RUN = false; lastRetryWaitAt = 0; lastBootstrap = null; unloadWaits = []; RESTARTING.clear(); HELD.clear(); }

/**
 * #2570: can a caller BELIEVE an outcome from this module?
 *
 * 🛑 WHY A CALLER CANNOT WORK THIS OUT ITSELF, and why the answer belongs here.
 * `run()` has TWO fake-success paths: the dry-run flag, and a missed
 * live-execution opt-in (which warns and then returns success for every
 * command). Both mark their PER-COMMAND result `dryRun`, but `markDryRun` marks
 * the top-level result only for the first, so an outcome produced entirely by
 * the second is indistinguishable from a real one to anybody downstream.
 *
 * ⚠️ AND THE OBVIOUS SUBSTITUTE IS WRONG. A caller that asks
 * `liveExecutionAllowed()` directly gets FALSE whenever a runner is injected,
 * even though an injected runner is precisely the case where the commands DO
 * run. Both halves are needed, and only this module knows the first.
 *
 * The one caller today is the #2570 disconnect-and-stop route, which goes on to
 * rename or delete the account the stopped agents were running on. It must not
 * do that on the strength of a stop that never happened.
 *
 * 🛑 WHAT IT DOES NOT SEE, said here so nobody reads it as wider than it is. It
 * inspects THIS module's `runner` only. On win32 the actual commands go through
 * `engine/win32job.js` and `engine/win32stop.js`, each of which carries its own
 * independent `setRunner` seam that this function cannot see. Production is
 * unaffected either way, because `liveExecutionAllowed()` is a single global flag
 * that the board arms regardless of platform, so the second half of this `||`
 * answers true there. The gap is a test-only false NEGATIVE: a win32 test that
 * seeds runners into those two modules without also seeding this one would make
 * this answer `false` and the #2570 route would then distrust a stop that really
 * did happen, and refuse. Reaching into both modules for an accessor they do not
 * expose would couple this module to their internals for a case no test
 * exercises today; the honest move is to say so, and to add it when a win32
 * caller actually needs it.
 */
function commandsAreReal() { return !!runner || liveExec.liveExecutionAllowed(); }

/* #4006: the last Mac bootstrap's answer, for ops.diagnose. */
let lastBootstrap = null;
/* #4006: how long a restart waits before trying its job's bootstrap a second time. bootout returns
   before launchd has finished unloading the job, and a bootstrap sent into that gap can answer
   "already loaded" (5, treated as success) for a job that is then gone. The env is the test seam only. */
function relaunchRetryMs() {
  const v = Number(process.env.AGENT_WORKFORCE_RELAUNCH_RETRY_MS);
  return Number.isFinite(v) && v >= 0 ? v : 2000;
}
function sleepMs(ms) { if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
/* The wait blocks this whole process (restart is synchronous), so a burst of failing restarts in one sweep must not
   add up: only the first failure in a RETRY_WAIT_WINDOW_MS window waits; later ones in the burst retry at once. */
const RETRY_WAIT_WINDOW_MS = 10 * 1000;
let lastRetryWaitAt = 0;
function retryWait() {
  const now = Date.now();
  if (now - lastRetryWaitAt < RETRY_WAIT_WINDOW_MS) return;
  const ms = relaunchRetryMs();
  if (ms > 0) lastRetryWaitAt = now;
  sleepMs(ms);
}
/* The trade-off, stated: the second and later failures in one burst retry at once, so their second try does not
   get the wait the bootout race needs. Accepted, because a board frozen for N waits is worse than a second try
   that may not help; those agents still end on the failed card. */
/* #4964: how long a restart waits, after bootout, for launchd to finish unloading the job before it bootstraps.
   MEASURED on a build Mac (0.7.16): the bootout returned at once, the job then sat in `state = SIGTERMed` for 4.5 s
   while its supervisor shut down, and only then was gone. A bootstrap sent into that gap answers 5 ("already
   loaded", success), `launchctl print` still answers for the dying job, so the restart is "confirmed" and the
   #4006 second try never runs; the job then unloads and nothing brings the agent back. That is every
   "Switch & Restart to Gemini" agent Josh could not message on Mortals (it ran on, unsupervised, in a pane the
   board could not tie to a job). 25 s is above launchd's default ExitTimeOut (20 s, which create.js's plist does
   not change), so a job launchd is still allowed to keep is waited for. The env is the test seam only. */
function unloadWaitMs() {
  const raw = process.env.AGENT_WORKFORCE_UNLOAD_WAIT_MS;
  const v = raw === undefined || raw === '' ? NaN : Number(raw);
  if (Number.isFinite(v) && v >= 0) return v;
  /* A test that injects its own launchctl (setRunner) scripts every call it expects; its print answers "loaded"
     forever, so the wait is off there unless the test asks for it (the #4964 tests do). A board whose commands are
     not real (dry run, or live execution not allowed: the browser-check boards) has nothing to wait for, and its
     print answers "loaded" forever too. Live: 25 s. */
  if (runner || !commandsAreReal() || DRY_RUN) return 0;   // (waitUnloaded's dryRun answer is the backstop)
  return 25000;
}
const UNLOAD_POLL_MS = 100;
const UNLOAD_PRINT_TIMEOUT_MS = 2000;
/* The wait blocks this whole process (restart is synchronous, in a route), so a burst (the class-1 sweep restarts
   every flagged agent in one tick) must not freeze the board for N waits: at most UNLOAD_BURST_MS of waiting in any
   UNLOAD_BURST_WINDOW_MS. A restart past that allowance does not wait, and the restart does not trust a bootstrap
   that answered "already loaded" while the old job was still held (restartSteps), so it ends PARTIAL, on the
   failed card, rather than as a RESTARTED with no job. The trade-off, stated: past the allowance (a long class-1
   sweep) an agent is left stopped and on the failed card, where before it was left stopped under a false
   RESTARTED. PARTIAL here does not mean nothing changed. */
const UNLOAD_BURST_MS = 30 * 1000;
const UNLOAD_BURST_WINDOW_MS = 60 * 1000;
let unloadWaits = [];   // { at, ms }: the waits inside the window
function unloadAllowance(now) {
  const v = Number(process.env.AGENT_WORKFORCE_UNLOAD_BURST_MS);   // test seam only
  const cap = process.env.AGENT_WORKFORCE_UNLOAD_BURST_MS && Number.isFinite(v) && v >= 0 ? v : UNLOAD_BURST_MS;
  unloadWaits = unloadWaits.filter((w) => now - w.at < UNLOAD_BURST_WINDOW_MS);
  return Math.max(0, cap - unloadWaits.reduce((n, w) => n + w.ms, 0));
}
/* Gone only on launchd's own "no such service": 113, `Could not find service` (MEASURED on a build Mac). Any other
   failure of print (a timeout, a launchctl error) says nothing about the job, so it is not read as gone. */
function printSaysGone(out) {
  if (!out || out.ok !== false) return false;
  return out.code === 113 || /could not find service/i.test(`${out.stderr || ''}${out.stdout || ''}`);
}
/* True once launchd no longer holds `label` (or when there is nothing real to wait for), false if it is still held
   when the wait runs out or the burst allowance is spent. Blocking, like retryWait: restart is synchronous. */
function waitUnloaded(label) {
  const base = unloadWaitMs();
  if (base <= 0) return true;   // no wait asked for: not even a look (the scripted tests' call lists stay exact)
  const started = Date.now();
  const budget = Math.min(base, unloadAllowance(started));
  const gone = driveSync(unloadSteps(label, budget));
  const spent = Date.now() - started;
  if (spent > 0) unloadWaits.push({ at: started, ms: spent });
  return gone;
}
/* #6173: the same wait for the async driver. It blocks nothing, so it takes the whole wait and neither spends nor is
   limited by the burst allowance above, which exists only because the synchronous wait freezes the board. */
async function waitUnloadedAsync(label, ctl) {
  const base = unloadWaitMs();
  if (base <= 0) return true;
  return driveAsync(unloadSteps(label, base), ctl);   // the restart's own abandon reaches its polls too (review 4)
}
/* The polls of one unload wait: true once launchd no longer holds `label`, false if it still does at `budget`. */
function* unloadSteps(label, budget) {
  const started = Date.now();
  for (;;) {
    const left0 = budget - (Date.now() - started);
    const out = yield { exec: ['/bin/launchctl', ['print', `gui/${process.getuid()}/${label}`],
      { timeout: Math.max(200, Math.min(UNLOAD_PRINT_TIMEOUT_MS, left0)) }] };   // a print never carries the wait far past its budget
    if (out && out.dryRun) return true;
    if (printSaysGone(out)) return true;
    const left = budget - (Date.now() - started);
    if (left <= 0) return false;
    yield { sleep: Math.min(UNLOAD_POLL_MS, left) };
  }
}
/* #4964: did the last Mac bootstrap really load a job (answer 0)? Right after a bootout whose job was still held, an
   "already loaded" (5) is the dying job, not a new one. */
function bootstrapLoadedNew(boot = lastBootstrap) {
  return Boolean(boot && boot.ok === true);
}


/* kosmos#10812: a command's own environment and output size, when it names them (the process table needs both). */
function execExtra(opts) {
  const o = opts || {};
  return { ...(o.env ? { env: o.env } : {}), ...(o.maxBuffer ? { maxBuffer: o.maxBuffer } : {}) };
}
function run(file, args, opts) {
  if (runner) return runner(file, args);
  if (DRY_RUN) return { ok: true, stdout: '', dryRun: true };
  /* #1598: fail closed. Live launchctl/tmux only when production has opted in;
     otherwise refuseOrWarn throws (in a test, refusing to fake success past a
     missing seam) or warns loudly and we dry-run (in production, never fatal). */
  if (!liveExec.liveExecutionAllowed()) {
    liveExec.refuseOrWarn('engine/remove.js', file, args);
    return { ok: true, stdout: '', dryRun: true };
  }
  try {
    return { ok: true, stdout: execFileSync(file, args, { encoding: 'utf8', timeout: (opts && opts.timeout) || 20000, stdio: ['ignore', 'pipe', 'pipe'], ...execExtra(opts) }) };
  } catch (err) {
    // ⚠️ THE EXIT CODE IS CARRIED. "Already gone" and "it failed" are both
    // non-zero here and mean opposite things: `bootout` answers 3 for a job that
    // is not loaded, `kill-session` answers 1 for a session that is not there.
    // A bare failure threw that away, and the caller then treated every outcome
    // as success.
    /* #4006: and what launchctl SAID. A restart whose job did not load is the #3418 class, and its
       cause is in this text; dropping it left nothing to find it with. */
    const text = (v) => (v == null ? '' : String(v)).slice(0, 2000);
    return { ok: false, code: err && typeof err.status === 'number' ? err.status : null,
      stdout: text(err && err.stdout), stderr: text(err && err.stderr) };
  }
}

/**
 * #6173: ONE RESTART BODY, TWO DRIVERS. The restart is written as a generator that yields every command and every
 * wait instead of running them; a driver answers each yield.
 *
 *   driveSync   run() (execFileSync) and Atomics.wait: exactly what every caller had before, burst cap included.
 *   driveAsync  execFile and timers: the board's thread is free between and during the commands. An account move's
 *               restarts use it, so moving many agents does not freeze the board once per agent.
 *
 * Yields: { exec: [file, args, opts] } -> run()'s answer; { sleep: ms }; { unload: label } -> gone?;
 * { retry: true } (the #4006 wait); { roster: true } -> status.paneRoster(); { call: { sync, async } } (kosmos#9403) ->
 * sync() under driveSync, await async() under driveAsync: a read a module owns, kept on its own seams and limits.
 * A driver that throws answering a yield throws INTO the generator, so a try in the body sees it as before.
 */
function answerSync(y) {
  if (y.exec) return run(y.exec[0], y.exec[1], y.exec[2]);
  if (y.sleep !== undefined) return sleepMs(y.sleep);
  if (y.unload !== undefined) return waitUnloaded(y.unload);
  if (y.retry) return retryWait();
  if (y.roster) return status.paneRoster();
  if (y.call) return y.call.sync();   // kosmos#9403: a read a module owns, answered by its own sync function
  throw new Error('a restart step yielded something no driver answers');
}
async function answerAsync(y, ctl) {
  if (y.exec) return runAsync(y.exec[0], y.exec[1], y.exec[2]);
  if (y.sleep !== undefined) return new Promise((r) => setTimeout(r, Math.max(0, y.sleep)));
  if (y.unload !== undefined) return waitUnloadedAsync(y.unload, ctl);
  if (y.retry) { const ms = relaunchRetryMs(); return new Promise((r) => setTimeout(r, ms)); }
  if (y.roster) return status.paneRosterAsync();
  if (y.call) return y.call.async();   // kosmos#9403: ... and by its own non-blocking one here
  throw new Error('a restart step yielded something no driver answers');
}
function driveSync(gen) {
  let r = gen.next();
  while (!r.done) {
    let answer;
    try { answer = answerSync(r.value); } catch (err) { r = gen.throw(err); continue; }
    r = gen.next(answer);
  }
  return r.value;
}
async function driveAsync(gen, ctl) {
  let r = gen.next();
  /* Abandoned at its cap (restartAsync): an answer that came in late, or a throw, is not acted on, and no further
     command is sent, so a restart given up on can never bootstrap after its hold was released. Checked at the top of
     every turn, so the throw path is covered too (review 3). */
  const stop = () => { try { gen.return(); } catch { /* nothing to finish */ } return null; };
  while (!r.done) {
    if (ctl && ctl.abandoned) return stop();
    let answer;
    let failed = null;
    try { answer = await answerAsync(r.value, ctl); } catch (err) { failed = { err }; }
    if (ctl && ctl.abandoned) return stop();
    r = failed ? gen.throw(failed.err) : gen.next(answer);
  }
  return r.value;
}
/* run() through execFile: the same answer shape, exit code and output kept. A runner, dry-run or the closed gate go
   through run() itself (no live command runs there, so nothing blocks), unless a test injected an async runner. */
function runAsync(file, args, opts) {
  if (asyncRunner) return Promise.resolve(asyncRunner(file, args, opts));
  if (runner || DRY_RUN || !liveExec.liveExecutionAllowed()) return Promise.resolve(run(file, args, opts));
  return execAsync(file, args, opts);
}
/* The live half of runAsync, apart so a test can run a real process through it (the gate keeps runAsync off it there). */
/* ⚠️ IT ALWAYS ANSWERS (#6173 review 5). An abandoned restart keeps its hold until its in-flight command ends, and a
   held agent holds board restarts and updates, so "every command is bounded" has to be true: the limit kills with
   SIGKILL (a SIGTERM can be ignored), and a last timer answers even if the process's pipes never close (a child that
   left a grandchild holding them), so the answer comes within the limit plus 5 s whatever the process does. */
const EXEC_HARD_GRACE_MS = 5000;
function execAsync(file, args, opts) {
  return new Promise((resolve) => {
    const text = (v) => (v == null ? '' : String(v)).slice(0, 2000);
    const limit = (opts && opts.timeout) || 20000;
    let answered = false, hard = null;
    const answer = (v) => { if (answered) return; answered = true; clearTimeout(hard); resolve(v); };
    let child;
    try {
      child = execFile(file, args, { encoding: 'utf8', timeout: limit, killSignal: 'SIGKILL', ...execExtra(opts) }, (err, stdout, stderr) => {
        if (!err) { answer({ ok: true, stdout }); return; }
        /* Killed at its limit: no exit code, on every platform (Windows reports a terminated process as exit 1, which
           would read as a real answer; review 7). */
        answer({ ok: false, code: !err.killed && typeof err.code === 'number' ? err.code : null, stdout: text(stdout), stderr: text(stderr) });
      });
    } catch (err) { answer({ ok: false, code: null, stdout: '', stderr: text(err && err.message) }); return; }
    hard = setTimeout(() => answer({ ok: false, code: null, stdout: '', stderr: 'it did not answer within its time limit' }), limit + EXEC_HARD_GRACE_MS);
    if (hard.unref) hard.unref();
    if (child && child.stdin) child.stdin.end();
  });
}

/* ── the record of what has been removed ─────────────────────────────────── */

/**
 * ⚠️ Kosmos's OWN list, because removal is a fact about Kosmos rather than
 * about the machine. The agent's files are still there and its launchd job is
 * still on disk; what changed is that we stopped it and no longer show it. That
 * state has to live somewhere we control, and it has to carry enough to put the
 * agent back exactly.
 */
/**
 * ⚠️ TWO DIFFERENT QUESTIONS, and answering them the same way loses data.
 *
 * `readRemoved` fails OPEN — an unreadable list means we are not hiding
 * anything, because a board that hides agents for a reason nobody can inspect
 * is worse than one that shows too many. That is right for the QUERY.
 *
 * It is wrong as the base of a read-modify-write. `writeRemoved(readRemoved()
 * ...)` on a transiently unreadable file (EACCES after a permissions change, a
 * truncated write, an EIO) starts from an empty list and then persists it —
 * silently discarding every OTHER removed agent's `label`, `plist` and
 * `shownAs`. Those three fields are the only thing that makes Restore possible,
 * so one unlucky read turns every other removed agent into the state with no
 * way back that this whole module is shaped around avoiding. The fail-open then
 * hides the damage: the board simply shows them again, running or not.
 *
 * So writers use `readRemovedForWrite`, which distinguishes "there is no file
 * yet" (safe to start empty) from "there is a file and I could not read it"
 * (refuse, and let the caller report a partial).
 */
function readRemoved() {
  const got = readRemovedForWrite();
  return got === UNREADABLE ? [] : got;
}

/** Sentinel: the file is there and we could not read it. NOT the same as absent. */
const UNREADABLE = Symbol('removed-list-unreadable');

function readRemovedForWrite(file = REMOVED_FILE) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    // ENOENT is the ordinary first-run case: nothing has ever been removed.
    if (err && err.code === 'ENOENT') return [];
    return UNREADABLE;
  }
  try {
    const parsed = JSON.parse(raw);
    // ⚠️ A file that parses to something that is not a list is CORRUPT, not
    // empty. Treating it as empty is the same overwrite by another route.
    if (!Array.isArray(parsed)) return UNREADABLE;
    return parsed.filter((r) => r && typeof r.name === 'string');
  } catch {
    return UNREADABLE;
  }
}

function writeRemoved(list) {
  fs.mkdirSync(path.dirname(REMOVED_FILE), { recursive: true });
  // Written beside and renamed: this file decides what the board shows, and a
  // half-written one read as "nothing is removed" would put every stopped agent
  // back on screen.
  // #5434 slice 17: flushed before it replaces the file (store.saveFlushed), so a crash cannot leave it zero-filled.
  store.saveFlushed(REMOVED_FILE, `${JSON.stringify(list, null, 2)}\n`);
}

/**
 * The removed names, keeping "we could not read the list" as its own answer.
 *
 * ⚠️ `readRemoved` fails OPEN, which is right for the board (hiding agents for
 * a reason nobody can inspect is worse than showing too many) and wrong for
 * anything that ACTS. Registering a login job for an agent somebody removed
 * would put it back on the board and start it, which is the single thing
 * removal promises will not happen — so a caller that is about to act gets the
 * failure rather than an empty list, and can refuse.
 */
function removedNamesFrom(file) {
  const got = readRemovedForWrite(file);
  if (got === UNREADABLE) return { ok: false, names: [] };
  return { ok: true, names: got.map((r) => r.name) };
}
function removedNames() { return removedNamesFrom(REMOVED_FILE); }

/* The same answer for ANOTHER Kosmos, whose store this process is not serving
   (#1704 PR4): importing an agent from a Kosmos must not offer or copy one the
   person removed there. Same parser, same "could not read" answer. */
function removedNamesIn(storeRoot) { return removedNamesFrom(path.join(storeRoot, REMOVED_FILENAME)); }

/* kosmos#7409 (an outside user's list): launchd keeps `disable` in its own per-machine database, never in the plist,
   and Migration Assistant copies ~/Library/LaunchAgents but not that database. So after a move a removed agent's plist
   loads at login, enabled, and the agent runs again in its tmux session. At board start, each removed agent whose
   recorded job launchd does not hold disabled gets removal's own three steps again: `disable`, `bootout`, and its
   session ended when the board can tie it to the agent (review 1: the session is not the job's, so bootout alone
   leaves the agent running, hidden from the board). Restore's `enable` undoes it, as it undoes a removal.
   Only a label removal itself would record for the record's own name (create.serviceLabel in this Kosmos, or the
   default Kosmos's legacy com.<name>.discord) is used: removed.json is a file a person can edit. Nothing runs in a
   dry run. A record of an agent the person chose to leave running (the untied override) is never swept: that
   promise is the button's. A name removal itself would refuse (unsafeToActOn: a path step, a leading dash, another
   Kosmos's separator) is skipped. On every start, not only after a move, a removed agent still loaded is unloaded
   and then its tied session ended, so a half-done removal is finished.
   The board's roster is read once (review 2: once per agent blocked the board's thread at start). An agent launchd
   already holds disabled is still unloaded (bootout; review 3: a session ended while its job is loaded is started
   again by KeepAlive), and only then its session ended when the board ties it to the agent (review 2). So a tied
   session of a removed agent is ended on EVERY start, including one a person started again by hand (review 7).
   Review 7: bootout returns before the job has stopped, so a job this run unloaded is waited on (waitUnloaded,
   bounded) before the roster read, and one with no session on the roster yet is a recheck for the retry.
   Returns { ok, reapplied: [names], failed: [names], unsure: [names], recheck: [names], because? }: failed is a step
   launchd or tmux refused; unsure is a session the board could not tie to the agent, or could not ask about, left
   alone (every run, never skipped); recheck is a job this run unloaded with no session on the roster yet (review 7: a
   supervisor starting one can land after the read), which makes the run not clean so the retry looks again. */
function reapplyRemovedDisables({ platform = process.platform, uid = null } = {}) {
  const none = { ok: true, reapplied: [], failed: [], unsure: [], recheck: [] };
  if (platform !== 'darwin') return none;
  if (!commandsAreReal() || (DRY_RUN && !runner)) return none;   // as waitUnloaded: a live dry run reads nothing real
  const list = readRemovedForWrite();
  if (list === UNREADABLE) return { ...none, ok: false, because: 'the list of removed agents could not be read' };
  const wid = launchidentity.currentWorldId();
  const owned = [];
  const seen = new Set();
  for (const r of list) {
    if (!r || typeof r.name !== 'string' || typeof r.label !== 'string') continue;
    if (r.leftRunningByChoice === true) continue;   // the person kept that session (its label is null today; a second guard)
    const clean = create.cleanName(r.name);
    if (!clean || unsafeToActOn(clean)) continue;
    const ours = r.label === create.serviceLabel(clean, wid) || (launchidentity.isDefaultWorld(wid) && r.label === `com.${clean}.discord`);
    if (!ours || seen.has(r.label)) continue;
    seen.add(r.label);
    owned.push({ name: clean, label: r.label });
  }
  if (!owned.length) return none;
  const id = uid != null ? uid : process.getuid();
  const held = run('/bin/launchctl', ['print-disabled', `gui/${id}`]);
  if (!held || held.ok === false) return { ...none, ok: false, because: 'launchd did not say which jobs it holds disabled' };
  // `"<label>" => disabled` (macOS 13 on) or `=> true` (before). A job launchd has never seen has no line: enabled.
  const off = new Set();
  for (const line of String(held.stdout || '').split('\n')) {
    const m = /^\s*"([^"]+)"\s*=>\s*(disabled|true)\s*$/.exec(line);
    if (m) off.add(m[1]);
  }
  const out = { ok: true, reapplied: [], failed: [], unsure: [], recheck: [] };
  // A launchctl that gave no answer at all (no exit code: a timeout) stops the sweep: the rest would each wait as long.
  const silent = (r) => !r || (r.ok === false && r.code == null);
  // First every job step, as removeInner: disable (if launchd does not hold it disabled), then bootout (3 is launchd for
  // "not loaded", the end state wanted).
  const stopped = [];
  for (let i = 0; i < owned.length; i += 1) {
    const { name, label } = owned[i];
    if (!off.has(label)) {
      const dis = run('/bin/launchctl', ['disable', `gui/${id}/${label}`]);
      if (silent(dis)) { out.failed.push(...owned.slice(i).map((o) => o.name)); break; }
      if (dis.ok === false) { out.failed.push(name); continue; }
    }
    const boot = run('/bin/launchctl', ['bootout', `gui/${id}/${label}`]);
    if (silent(boot)) { out.failed.push(...owned.slice(i).map((o) => o.name)); break; }
    if (!(boot.ok !== false || boot.code === 3)) { out.failed.push(name); continue; }
    // Review 7: bootout returns before the job has stopped (#4964 measured 4.5 s); wait, bounded, before the roster read.
    const justUnloaded = boot.ok !== false;
    if (justUnloaded) waitUnloaded(label);
    stopped.push({ name, label, changed: !off.has(label) || justUnloaded, justUnloaded });
  }
  /* Then ONE roster read, after the jobs are unloaded (review 5: read before, a supervisor starting its session at login
     could slip past the snapshot). A roster tmux cannot give is an unknown for each agent, never "nothing running". */
  let cards = null;
  if (stopped.length) { try { cards = status.paneRoster(); } catch { cards = null; } }
  const tie = (name) => {
    if (!Array.isArray(cards)) return { kind: FOUND.UNKNOWN, session: null };
    const card = cards.find((c) => c && c.sessionName === name);
    if (!card) return { kind: FOUND.NONE, session: null };
    if (!card.session) return { kind: FOUND.UNKNOWN, session: null };
    return card.isNamedOurs ? { kind: FOUND.OURS, session: card.session } : { kind: FOUND.UNTIED, session: card.session };
  };
  for (const { name, changed, justUnloaded } of stopped) {
    const found = tie(name);
    if (found.kind === FOUND.OURS) {
      if (!sessionOps('darwin').end(found.session)) { out.failed.push(name); continue; }
      out.reapplied.push(name);   // a session ended is a change, whatever launchd already held
      continue;
    }
    if (found.kind === FOUND.UNKNOWN || found.kind === FOUND.UNTIED) {
      out.unsure.push(name);   // left alone, as a removal leaves it, and said every time (review 7: never skipped silently)
      continue;
    }
    // No session on the roster.
    if (justUnloaded) out.recheck.push(name);   // one a supervisor was starting may not be on it yet: the retry looks again
    if (changed) out.reapplied.push(name);   // else already disabled, not loaded, not running: nothing to say
  }
  out.ok = !out.failed.length && !out.unsure.length && !out.recheck.length;
  return out;
}

/* kosmos#7409: the board-start half, so it is tested and server.js only calls it. A real board (`enforcing`, which a
   sandboxed fixture never is) runs reapplyRemovedDisables once, `afterMs` after it starts, and says what it did on the
   board's own log (stdout, stderr). Returns whether it was scheduled. */
function reapplyAtBoardStart({ enforcing, afterMs = 2000, retryMs = 30000, setTimer = setTimeout, out = (t) => process.stdout.write(t), err = (t) => process.stderr.write(t) } = {}) {
  if (!enforcing) return false;
  // Review 2: once more, 30 s on, when the first run was not clean (a board up before the login session answers).
  const runOnce = (again) => {
    try {
      let kept;
      try { kept = reapplyRemovedDisables(); } catch (e) { kept = { ok: false, reapplied: [], failed: [], unsure: [], recheck: [], because: String(e && e.message) }; }
      if (!kept.ok && again) { const t2 = setTimer(() => runOnce(false), retryMs); if (t2 && typeof t2.unref === 'function') t2.unref(); }
      if (kept.reapplied.length) out(`Kosmos: removed agents switched off again: ${kept.reapplied.join(', ')}\n`);
      if (kept.failed.length) err(`Kosmos: could not switch off every removed agent: ${kept.failed.join(', ')}\n`);
      if (kept.unsure.length) err(`Kosmos: removed agents whose running session could not be tied to them, left alone: ${kept.unsure.join(', ')}\n`);
      // Only the last run says it: the first run's recheck is what the retry is for.
      if (kept.recheck.length && !again) err(`Kosmos: removed agents just stopped, not looked at again for a running session: ${kept.recheck.join(', ')}\n`);
      if (kept.because) err(`Kosmos: could not check removed agents' startup jobs: ${kept.because}\n`);
    } catch (e) { err(`Kosmos: could not check removed agents' startup jobs: ${String(e && e.message)}\n`); }
  };
  const t = setTimer(() => runOnce(true), afterMs);
  if (t && typeof t.unref === 'function') t.unref();
  return true;
}

/** Is this agent currently removed from Kosmos? */
function isRemoved(name) {
  const clean = create.cleanName(name);
  return readRemoved().some((r) => r.name === clean);
}

/* kosmos#10141: the removed name that this one matches in other capitals, or null. Only for refusing a NEW name (create):
   isRemoved stays exact, because Kosmos wrote removed records in capitals for agents still running under the lowercase
   name before #8112 and #8177, and a caseless isRemoved would read those live agents as removed (win32inbox would then
   advance past their messages). The restart lookup and guard in server.js fold case themselves, on purpose:
   Restart is refused for such an agent on Linux now as it already was on a Mac and Windows (the card's call). */
function removedOtherCase(name) {
  const want = create.cleanName(name).toLowerCase();
  if (!want) return null;
  const exact = create.cleanName(name);
  const hit = readRemoved().find((r) => r.name !== exact && String(r.name).toLowerCase() === want);   // review 4: other capitals only
  return hit ? hit.name : null;
}

/**
 * The account directory this agent ran on, IF restoring it would point at a
 * directory that is gone. `null` when a restore is not blocked for this reason.
 *
 * 🔑 #2615: EXPORTED SO THE SCREEN AND THE REFUSAL CANNOT DISAGREE. #2609 put
 * this test inline in `restore()`, which was right while the only consumer was
 * the refusal. The removed-list now needs the same answer BEFORE the click, to
 * grey the Restore control out, and a browser cannot stat a filesystem.
 * 🛑 The tempting shape is four lines of `readJob` + `existsSync` copied into
 * the route. Do not: a pre-click state whose whole job is to agree with a
 * post-click refusal is the last place two implementations of one fact belong,
 * and a control greyed out where the engine would have said YES is worse than
 * the click-then-refuse it replaces, because it fails in the direction nobody
 * reports.
 *
 * The scope is #2609's and is deliberately narrow. Each bullet is pinned by an
 * arm:
 *  - **win32 is now covered too (#2614), the #2609 follow-up this closes.** A
 *    win32 agent has no plist, but its configDir rides the Scheduled Task argv,
 *    so `win32job.configDirFor` reads it back into the same `{ configDir }` shape
 *    `readJob` produces on a Mac, and the one check below runs on both platforms.
 *    A task we could not read yields no configDir and the guard skips it, the same
 *    fail-open posture as a missing plist.
 *  - **A default-account agent has `configDir: null`** and is untouched: no
 *    CLAUDE_CONFIG_DIR in its plist, and the default `~/.claude` always exists.
 *  - **A gone plist** makes `readJob` return null, which is the separate
 *    `plistGone` case, not this one. This fires only when the plist EXISTS and
 *    names a configDir that does not.
 *
 * ⚠️ `fs.existsSync` matches the sibling `startableGone` check and its macOS
 * case-insensitivity errs SAFE here: a case-variant dir reads as PRESENT, so
 * the restore is allowed and the engine's own later steps decide. Erring the
 * other way would grey out a control that works.
 */
function restoreBlockedByMissingAccountDir(name, platform) {
  const clean = create.cleanName(name);
  /* #2614: win32 no longer opts out. A win32 agent has no plist for
     `create.readJob` to read, but its configDir rides the Scheduled Task argv, so
     `win32job.configDirFor` reads it back into the same `{ configDir }` shape the
     Mac side produces, and the one check below runs on both platforms. A task we
     could not read (`known: false`) yields no configDir, so the guard skips rather
     than guessing -- the same fail-open posture as a missing plist. */
  /* The platform is passed to readJob too: it now follows the platform itself, so
     an injected 'darwin' has to reach it or a Mac check run on a Windows host
     would read that host's Scheduled Task instead of the plist. */
  const launched = (platform || process.platform) === 'win32'
    ? win32job.configDirFor(clean)
    : create.readJob(clean, undefined, platform);
  if (launched && launched.configDir && !fs.existsSync(launched.configDir)) return launched.configDir;
  return null;
}

/** The removed agents, newest first, for the "show removed" list. */
function removedAgents() {
  return readRemoved().slice()
    .sort((a, b) => String(b.removedAt || '').localeCompare(String(a.removedAt || '')));
}

/* ── finding the job that starts an agent ────────────────────────────────── */

/**
 * The launchd label that starts this agent, whoever created it.
 *
 * ⚠️ TWO CONVENTIONS, because the board shows agents from both worlds: ours are
 * `com.kosmos.agent.<name>`, and the fleet's own are `com.<name>.discord`. We
 * look for a plist that exists rather than guessing a label, so an agent with
 * neither is reported as having no job rather than as having one we then fail
 * to stop.
 */
/**
 * Does this exact path exist, spelled exactly this way?
 *
 * ⚠️ `fs.existsSync` IS NOT AN ANSWER TO THAT QUESTION ON THIS PLATFORM. macOS
 * volumes are case-insensitive by default (verified on this machine), so
 * `existsSync` happily resolves `.../CASEY` to `casey`'s real file.
 *
 * That is not cosmetic here, because every step AFTER the probe keys on the
 * exact string the caller passed. Measured, in a sandbox, against a real
 * `casey` agent running in tmux:
 *
 *     remove('CASEY') -> "casey has been removed from Kosmos."
 *     commands run:      disable gui/501/com.kosmos.agent.CASEY
 *                        bootout gui/501/com.kosmos.agent.CASEY
 *     isHidden('casey') = false
 *
 * So: the screen names a live agent as removed, NOTHING is done to that agent,
 * and a **persistent disabled override is written into launchd's per-user
 * database under a label that has never existed** -- with no file anywhere
 * recording it, which is precisely the invisible state the README's `enable`
 * paragraph exists to warn about.
 *
 * Asking the DIRECTORY for its real entry names is the only way to get a
 * case-sensitive answer out of a case-insensitive volume.
 */
function existsExactly(full) {
  try {
    return fs.readdirSync(path.dirname(full)).includes(path.basename(full));
  } catch {
    return false;
  }
}

/**
 * The job-level acts, per platform -- the four things a removal or a restore
 * does to the thing that starts an agent.
 *
 * 🛑 EVERY ONE OF THESE WAS A BARE `launchctl` CALL, AND THIS FILE HAD NO win32
 * BRANCH AT ALL -- but the way that failed is worth stating exactly, because it
 * is quieter than it looks. The launchctl calls were never REACHED on Windows:
 * `jobFor` decides whether there is a job by stat-ing a `.plist`, no plist exists
 * on win32, so it answered null and the whole `if (job)` block was skipped. A
 * removal therefore reported success, and `recoveryRoute` told the person
 * "nothing will start it again on its own" -- while the Scheduled Task sat there
 * registered and enabled. At the next logon the agent came back, and the record
 * said it had been removed. (Had the block been reached it would have thrown
 * instead: `process.getuid` is not a function on win32, and `step` catches, so it
 * would have surfaced as "we could not stop it".) #570's create half landed
 * before this, which is exactly the window in which an agent could be made and
 * never unmade.
 *
 * 🔑 THE MAC'S PAIRINGS ARE PRESERVED, because they are the design and not an
 * implementation detail:
 *
 *      launchctl disable   <->  schtasks /Change /DISABLE   persisted across logins
 *      launchctl bootout   <->  schtasks /End              ends the running one
 *      launchctl enable    <->  schtasks /Change /ENABLE    the exact inverse
 *      launchctl bootstrap <->  schtasks /Run              starts it now
 *
 * ⚠️ DISABLE-THEN-STOP ORDER IS LOAD-BEARING ON BOTH, and this file already says
 * why for the Mac: between the two there is a window in which the job is stopped
 * but still enabled, and a login inside that window brings it back. Windows has
 * the same window and a wider one besides -- disabling a task does nothing to the
 * SUPERVISOR already looping from the last logon, which is why `/End` is required
 * rather than optional.
 *
 * `name` is the agent's clean name and is what win32 addresses; `job`/`record`
 * carry the Mac's label and plist. Both are passed so neither platform has to
 * reconstruct the other's identifier.
 */
function jobOps(platform) {
  if ((platform || process.platform) === 'win32') {
    /* Pass the job's world through to win32job (its `worldId`, resolved by jobFor): otherwise
       every act re-derives the task from currentWorldId() and targets the BOOTED world, which is
       wrong whenever the job names a non-current world (#2935's hide of a non-active Kosmos). The
       Mac branch already gets this right because it acts on the world-keyed `job.label`. */
    return {
      win32: true,
      linux: false,
      disable: (name, job) => Boolean(win32job.disable(name, job && job.worldId).ok),
      stopNow: (name, job) => Boolean(win32job.end(name, job && job.worldId).ok),
      enable: (name, job) => Boolean(win32job.enable(name, job && job.worldId).ok),
      startNow: (name, job) => Boolean(win32job.start(name, job && job.worldId).ok),
      /* The pre-restart liveness identity, so the `loaded` step can tell the NEW supervisor from a
         leftover state file the old one wrote. win32-only; the Mac arm has no such op and
         restartSteps passes null there. #3431's genuine running-state check (liveness, not mere
         task registration) now lives entirely in the `loaded` STEP below (win32job.runningSteps);
         the sync `loaded` act was dead -- restartSteps always prefers the step form via `act`. */
      beforeRestart: (name) => require('./win32streamstate').liveIdentity(name),
      /* The Mac asks whether the plist is still on disk; the analog is whether
         the task is still registered. Same question, different substrate. */
      startableGone: (name, job) => win32job.status(name, job && job.worldId).registered !== true,
      /* #6183: the same restart acts as STEPS (the Mac/Linux analog). restartSteps prefers these when present, so
         BOTH drivers use them: the async restart runs them with runAsync off the board's thread, AND the sync
         restart drives them with driveSync -- so a win32 restart's schtasks now route through remove.js's
         run()/runAsync on both paths, where the sync arm above used win32job's/win32stop's own runners. That is the
         restart executor unifying across the two drivers; the plain sync acts above are NOT the restart's acts any
         more, they remain only for removeInner and other non-restart callers (world-switch, register), whose
         behaviour is unchanged. endSteps/startSteps clear PRESENCE_MEMO as win32job.run() does, so presence() is
         not left stale after a step-driven stop/start. Each step yields its schtasks call (stopNow/startNow) or its
         liveness waits (loaded yields { sleep } between state-file reads), which the driver answers; the generators
         normalize the result to win32job's shape and share the sync functions' parsers (endedOk/startedOk/idAccepts),
         so the two cannot drift. Each wraps the generator's { ok } to the Boolean restartSteps records as `r !== false`.
         win32 has no diagnose/waitUnloaded step, as the sync arm has none. */
      steps: {
        stopNow: function* (name, job) { const r = yield* win32job.endSteps(name, job && job.worldId); return Boolean(r && r.ok); },
        startNow: function* (name, job) { const r = yield* win32job.startSteps(name, job && job.worldId); return Boolean(r && r.ok); },
        loaded: function* (name, job, before) { const r = yield* win32job.runningSteps(name, job && job.worldId, { before }); return Boolean(r && r.ok); },
      },
    };
  }
  if ((platform || process.platform) === 'linux') {
    const lj = require('./linuxjob');
    /* #4918 review 6: every systemctl here goes through THIS module's run(), as the Mac arm's launchctl does, so
       setRunner, setDryRun / AGENT_WORKFORCE_DRY_RUN and the live-execution gate all hold on Linux too. */
    lj.ensureRuntimeDir();
    const via = (body) => lj.runWith((file, args) => run(file, args, { timeout: lj.SYSTEMCTL_TIMEOUT_MS }), body);
    // The job's world: its own worldId, else read back from the unit name a removal record kept (review 8).
    const wid = (job) => (job && job.worldId !== undefined) ? job.worldId
      : (job && job.label && lj.worldFromUnitName(job.label) !== null) ? lj.worldFromUnitName(job.label) : undefined;
    return {
      win32: false,
      linux: true,
      disable: (name, job) => via(() => Boolean(lj.disable(name, wid(job)).ok)),
      // A unit systemd never had is stopped, not a refused stop (review 14).
      stopNow: (name, job) => via(() => lj.stoppedOrNotLoaded(lj.stop(name, wid(job)))),
      enable: (name, job) => via(() => Boolean(lj.enable(name, wid(job)).ok)),
      startNow: (name, job) => via(() => Boolean(lj.startOnly(name, wid(job)).ok)),   // never re-enables (review 9)
      // A dry run answers as loaded, as the Mac's ok-means-loaded does (review 21). Here only: create's name check
      // must read a dry run as NOT loaded, or every dry-run creation is refused (review 23).
      loaded: (name, job) => DRY_RUN || via(() => Boolean(lj.loaded(name, wid(job)))),
      startableGone: (name, job) => !fs.existsSync(lj.unitPath(name, wid(job))),
      diagnose: (name, job) => {
        const u = lj.unitPath(name, wid(job));
        const st = via(() => lj.status(name, wid(job)));
        return {
          label: lj.unitName(name, wid(job)),
          unitExists: fs.existsSync(u),
          status: st,
        };
      },
      /* #6183: the same acts as steps, for the restart body's async driver (the Mac's `steps: MAC_STEPS` analog). The
         sync acts above stay for removeInner and other sync callers; restartSteps prefers these when present. Each
         step yields its systemctl call, which THIS module's run()/runAsync answers -- the same executor the sync acts
         reach through `via` (lj.runWith(run, ...)), so a dry run and the live gate hold here too. loadedSteps always
         yields is-active and reads a dry run as loaded from the per-result dryRun flag (engine/linuxwiring-4918
         pins this), so an injected runner always sees the command, which the async driver's proof depends on. */
      steps: {
        stopNow: (name, job) => lj.stopSteps(name, wid(job)),
        startNow: (name, job) => lj.startOnlySteps(name, wid(job)),
        loaded: (name, job) => lj.loadedSteps(name, wid(job)),   // a dry run is answered as loaded inside the step (its run() returns dryRun)
        diagnose: function* (name, job) {
          const status = yield* lj.statusSteps(name, wid(job));
          return { label: lj.unitName(name, wid(job)), unitExists: fs.existsSync(lj.unitPath(name, wid(job))), status };
        },
      },
    };
  }
  return {
    win32: false,
    linux: false,
    disable: (name, job) => {
      const off = run('/bin/launchctl', ['disable', `gui/${process.getuid()}/${job.label}`]);
      return Boolean(off && off.ok !== false);
    },
    stopNow: (name, job) => driveSync(MAC_STEPS.stopNow(name, job)),
    /* #4964: bootout returns before the job is gone; the restart waits for that before it bootstraps. */
    waitUnloaded: (name, job) => waitUnloaded(job.label),
    enable: (name, record) => {
      const on = run('/bin/launchctl', ['enable', `gui/${process.getuid()}/${record.label}`]);
      return Boolean(on && on.ok !== false);
    },
    startNow: (name, record) => driveSync(MAC_STEPS.startNow(name, record)),
    /* #3418: is the job actually LOADED right now? A bootstrap returning 0 is NOT the same as
       the job being loaded. Nora's launchd job was "registered on disk but never loaded" after
       a restart -- bootout removed it, the bootstrap did not truly reload it, and nothing
       checked, so the restart reported success while the agent had silently vanished with no
       KeepAlive left to revive it. `launchctl print gui/<uid>/<label>` exits non-zero for a
       label launchd does not hold loaded (measured), which is exactly the question the restart
       path must ask -- "is it loaded?" -- rather than startableGone's "is the plist on disk?". */
    loaded: (name, record) => driveSync(MAC_STEPS.loaded(name, record)),
    startableGone: (name, record) => !record.plist || !fs.existsSync(record.plist),
    /* #4006: when a restart's job did not load, what launchd said: the last bootstrap's code and
       output, and `launchctl print` of the job now. Kept in the failed disruption record. */
    diagnose: (name, record) => driveSync(MAC_STEPS.diagnose(name, record)),
    steps: MAC_STEPS,   // #6173: the same acts as steps, for the restart body (both drivers)
  };
}

/* #6173: the Mac's restart acts as steps that yield each launchctl call. The sync ops above drive these same steps, so
   there is one body per act. */
const MAC_STEPS = {
  *stopNow(name, job) {
    const out = yield { exec: ['/bin/launchctl', ['bootout', `gui/${process.getuid()}/${job.label}`]] };
    // 3 is launchd for "no such service", which is the end state we wanted.
    return Boolean(out && (out.ok !== false || out.code === 3));
  },
  *startNow(name, record) {
    /* ⚠️ Only bootstrap a plist that is still there. Somebody may have removed
       it by hand while the agent was off the board, and bootstrapping a file
       that is gone fails in a way worth reporting rather than hiding -- the
       enable still stands, so a later start by their own tooling works. */
    if (!record.plist || !fs.existsSync(record.plist)) { lastBootstrap = null; return true; }
    const up = yield { exec: ['/bin/launchctl', ['bootstrap', `gui/${process.getuid()}`, record.plist]] };
    lastBootstrap = up ? { ok: up.ok !== false, code: up.code == null ? null : up.code, stderr: up.stderr || '', stdout: up.stdout || '' } : null;   // #4006: for diagnose
    // 5 is launchd for "already loaded", which is the end state we wanted.
    return Boolean(up && (up.ok !== false || up.code === 5));
  },
  *loaded(name, record) {
    const out = yield { exec: ['/bin/launchctl', ['print', `gui/${process.getuid()}/${record.label}`]] };
    return Boolean(out && out.ok !== false);
  },
  /* `boot`: this restart's own bootstrap answer. Under the async driver another restart can run between the
     bootstrap and this print and overwrite `lastBootstrap`, so the restart body passes the one it kept. */
  *diagnose(name, record, boot = lastBootstrap) {
    const printed = yield { exec: ['/bin/launchctl', ['print', `gui/${process.getuid()}/${record.label}`]] };
    return {
      label: record.label || null,
      plistExists: Boolean(record.plist && fs.existsSync(record.plist)),
      bootstrap: boot,
      /* On success only the code: print's stdout carries the job's environment block. */
      print: printed ? { ok: printed.ok !== false, code: printed.code == null ? null : printed.code,
        text: printed.ok !== false ? '' : String(printed.stderr || printed.stdout || '').slice(0, 2000) } : null,
    };
  },
};

/**
 * Ending the agent's own session, per platform -- the act the job-level ops
 * above are NOT.
 *
 * 🛑 THIS FILE HAD TWO COPIES OF IT, AND THEY WERE THE LAST MAC-ONLY ASSUMPTION
 * IN THE REMOVAL LANE. `removeInner` and `restartInner` each carried the same
 * `kill-session` + look-again pair, written out twice, so #570's win32 work left
 * a Windows removal reporting:
 *
 *      it was not set to start on its own, so there was nothing to turn off  ok
 *      closed its window                                                     FAILED
 *
 * and a Restart button that could not work at all. Porting a duplicated pair is
 * how a platform arm lands in one copy and not the other, which is this repo's
 * most expensive recurring shape (three separate `tmux` gates, each found by
 * hand on a real box). One dispatch, two call sites.
 *
 * 🔑 THE MAC'S PAIRING IS PRESERVED, as it is in `jobOps`:
 *
 *      tmux kill-session  <->  taskkill /PID <pid> /T /F   ends the agent
 *      tmux has-session   <->  the pid is gone             the look-again
 *
 * ⚠️ THE LOOK-AGAIN IS PART OF THE CONTRACT, NOT AN EXTRA. Both platforms answer
 * "already gone" and "it failed" with a non-zero status, so the kill's own result
 * cannot tell them apart -- which is exactly how a removal comes to be reported
 * over an agent that is still running. `end` returns true only when the session
 * has been confirmed gone, on either platform. `win32stop` carries the win32 half
 * and states why its look-again asks the process rather than `agents --json`.
 *
 * `session` is what the roster tied to this agent, on both platforms: the tmux
 * session name on a Mac, and on win32 the recorded name `win32roster` emits.
 * Neither arm reconstructs the other's identifier.
 */
/* The tmux a removal or a restart runs when its caller names none: connect.tmuxBinPath, the one derivation sign-in
   already uses. On the Mac and Windows that is AGENT_WORKFORCE_TMUX_BIN, else Homebrew's path, exactly as before. On
   Linux it was the same Homebrew path, which no Linux box has: a board started without the variable (a dev
   `node server.js`) answered every restart of a running agent with "could not close its window" (#9405's diag). On
   Linux the variable is used when it is runnable, else create's Linux picker (PATH and the usual folders), else a bare
   `tmux`. Required at call time, as connect itself requires create: kept lazy by habit, not to break a cycle. */
function defaultTmux(platform) {
  return require('./connect').tmuxBinPath(platform || process.platform);
}
/* kosmos#7451: the reason a platform gave for a close that failed, as its own sentence (capitalised, with its full stop
   and a trailing space), to follow "we could not shut it down" or "we could not close its window". Empty when there is
   none: the Mac's tmux close gives none, so its sentences read exactly as before. sessionOps('win32') has already
   chosen what to say (a plain line for taskkill's own failure, nothing for a reason that repeats "still going"). */
function closeWhy(sops) {
  const why = String((sops && sops.because) || '').trim();
  if (!why) return '';
  return why.charAt(0).toUpperCase() + why.slice(1) + (/[.!?]\)?$/.test(why) ? '' : '.') + ' ';
}
/* kosmos#10812: a program can outlive its window (Gemini CLI does), and closing the session says nothing about it. Its
   processes are read before the close and what is left of them is ended some seconds after it: see windowleft.js for
   which, and why not the background jobs an agent started. Only where the commands are real: a test's injected runner
   scripts the calls it expects, and its answers describe no process that could be signalled. */
function windowsAreReal() { return !runner && !asyncRunner && !DRY_RUN && liveExec.liveExecutionAllowed(); }
const PS_OPTS = Object.freeze({ timeout: 5000, env: require('./tmuxsignin').PS_ENV, maxBuffer: 16 * 1024 * 1024 });   // one zone and locale for both reads, and room for a large host's table, as the sign-ins read it
function* windowBefore(tmux, session) {
  if (!windowsAreReal()) return [];
  // `=name:` and not `=name`, which list-panes also takes for another session's (see panesOf).
  const panes = windowleft.panesOf(yield { exec: [tmux, ['list-panes', '-s', '-t', `=${session}:`, '-F', windowleft.PANE_FORMAT], { timeout: 5000 }] }, session);
  if (!panes.length) return [];
  const rows = windowleft.tableOf(yield { exec: ['/bin/ps', [...windowleft.TABLE_ARGS], PS_OPTS] });
  if (!rows) console.error(`stop: ${session}: its processes could not be read before its window was closed, so a program left running will not be found`);
  return windowleft.membersOf(panes, rows);
}
/* Not waited for: a stop answers as soon as the window is gone, as before, and a restart's new session needs nothing of
   the old program's. The board's log says it when something was left. KNOWN LIMIT: a board that ends within those seconds
   leaves it, and switching to another Kosmos ends the board right after it closed the agents' windows. */
let windowWait = (ms) => new Promise((resolve) => { const t = setTimeout(resolve, ms); if (t.unref) t.unref(); });
function setWindowWait(fn) { windowWait = fn; }   // test seam
let windowLeftWork = Promise.resolve();   // the last one started, for a test to wait on
function windowLeftDone() { return windowLeftWork; }
function endWindowLeft(tmux, session, members) {
  if (!members.length) return;
  windowLeftWork = windowleft.endLeft(members, {
    ps: () => execAsync('/bin/ps', [...windowleft.TABLE_ARGS], PS_OPTS),
    panes: () => execAsync(tmux, ['list-panes', '-a', '-F', windowleft.PANE_FORMAT], { timeout: 5000 }),
    kill: (pid, sig) => process.kill(pid, sig),
    wait: (ms) => windowWait(ms),
  }).then((r) => {
    const how = r.unsure ? ' (whether they ended could not be read)' : r.killed ? ` (${r.killed} by force)` : '';
    if (r.ended) console.error(`stop: ${session}'s program was still running after its window closed; ended ${r.ended} process${r.ended === 1 ? '' : 'es'}${how}`);
    else if (r.why) console.error(`stop: ${session}: nothing it ran was ended after its window closed: ${r.why}`);
    return r;
  });
}
function sessionOps(platform, tmuxBin) {
  if ((platform || process.platform) === 'win32') {
    /* kosmos#7451: `because` keeps why the last close here failed, as one plain sentence chosen by win32stop's flags,
       so the removal and the restart can say it instead of a bare "could not". Only a flagged failure says anything:
       a reason win32stop adds later reaches nobody until it is flagged and worded here. `unsure`: we do not know
       whether the agent is still running (the list could not be read, the pid it gave was ours, or taskkill gave no
       clear answer), so the answer says it MAY still be. `begin` resets both before every close, failing toward
       "may" until `keep` reads a result: a close that throws (caught by the caller's step) never reads as "is still".
       A caller that reuses one sessionOps (worldstarts.js) therefore never reads an earlier agent's reason. */
    /* kosmos#10029: `unread`: the list of running agents could not be read, so no close was even tried. */
    /* `mayHaveClosed`: taskkill may have landed (no clear answer, or only part of its tree refused), so a restart
       cannot say "Nothing was changed". */
    const ops = { win32: true, because: null, unsure: false, unread: false, mayHaveClosed: false };
    /* `mayHaveClosed` starts false: a close that throws before its taskkill tried nothing, so "Nothing was changed" stays
       true. kosmos#10032: endSteps sets it the moment the taskkill is handed out, so a throw from then on (the taskkill
       itself, or the look-again) says it may have closed; `keep` replaces it with the real answer when one comes back.
       The sync `end` cannot see that moment (win32stop runs its taskkill inside), so a throw there still reads false;
       only the restart says "Nothing was changed", and it closes through endSteps. */
    const begin = () => { ops.because = null; ops.unsure = true; ops.unread = false; ops.mayHaveClosed = false; };
    const keep = (r) => {
      const failed = Boolean(r && r.ok !== true);
      ops.unsure = failed && (r.unknown === true || r.taskkillUnclear === true || r.childRefused === true || r.ownPid === true || r.stillRunning === true || r.partEnded === true);
      ops.unread = failed && r.unknown === true;
      /* stillRunning too: taskkill said it ended the tree and one look straight after still saw the pid (a codex
         agent's pid is its supervisor, which nothing restarts), so the close may well have landed. */
      ops.mayHaveClosed = failed && (r.taskkillUnclear === true || r.childRefused === true || r.stillRunning === true || r.partEnded === true);
      ops.because = !failed || r.stillRunning ? null   // a reason that only repeats "still going" is not said twice
        : r.ownPid || r.unknown || r.noPid ? r.because   // win32stop's own sentences, written for a person
        : r.windowsRefused ? 'Windows would not let us close it'   // taskkill's own words stay in the board log
        : r.childRefused ? 'Windows would not let us close part of it'
        : r.taskkillUnclear ? 'we asked Windows to close it and did not get a clear answer'
        : null;
      return Boolean(r && r.ok);
    };
    ops.end = (session) => { begin(); return keep(win32stop.end(session)); };
    /* #6183: the session close as a step, for the restart body's async driver. win32stop.endSteps resolves the
       pid (a read) then yields the taskkill, which remove.js's runAsync runs off the board's thread; wrap its
       { ok } to the Boolean the sync `end` returns (restartSteps records a step ok as `r !== false`); `keep` also
       records the reason (kosmos#7451). */
    ops.endSteps = function* (session) {
      begin();
      const it = win32stop.endSteps(session);
      let next = it.next();
      try {
        while (!next.done) {
          const s = next.value;
          if (s && Array.isArray(s.exec) && /^taskkill(\.exe)?$/i.test(path.win32.basename(String(s.exec[0])))) ops.mayHaveClosed = true;   // kosmos#10032
          let back;
          try { back = yield s; } catch (err) { next = it.throw(err); continue; }
          next = it.next(back);
        }
      } finally {
        if (!next.done) it.return();   // a driver that gives up (gen.return at its cap) closes the inner one too, as yield* did
      }
      return keep(next.value);
    };
    return ops;
  }
  const tmux = tmuxBin || defaultTmux(platform);
  /* #6173: one body as steps (each tmux call yielded), driven synchronously for `end`. */
  function* endSteps(session) {
    const before = yield* windowBefore(tmux, session);   // kosmos#10812
    // ⚠️ `=`-anchored, and the exit code carried: tmux answers 1 for a session
    // that is not there, which is success for our purposes.
    /* `finally`, so a restart given up on while its close was under way (driveAsync returns the generator) is followed up
       too: what is still in an open window is left alone, so a close that did not happen ends nothing. */
    let r;
    try { r = yield { exec: [tmux, ['kill-session', '-t', `=${session}`]] }; } finally { endWindowLeft(tmux, session, before); }   // kosmos#10812
    if (!(r && (r.ok !== false || r.code === 1))) return false;
    // ⚠️ Look again. The kill's own answer is not evidence the session has
    // gone, and this is the check that stops a removal or a restart being
    // reported over a live agent.
    const still = yield { exec: [tmux, ['has-session', '-t', `=${session}`]] };
    return Boolean(still && still.ok === false && still.code === 1);
  }
  return {
    win32: false,
    end: (session) => driveSync(endSteps(session)),
    endSteps,
  };
}

/* `worldId` (#1704 PR4 review round 3): the same answer about ANOTHER Kosmos --
   an import asks it of the Kosmos it copies INTO, which is not always the one this
   board serves. Absent means this process's own world, which is every other caller. */
function jobFor(name, platform, worldId) {
  const clean = create.cleanName(name);
  /* 🔑 ON WINDOWS THE JOB IS A SCHEDULED TASK, and there is no file to stat. The
     registration itself is the record, so `status` answers the question
     `existsExactly` answers below. `plist` stays null deliberately: every reader
     of it is asking "is there still a file that starts this", and on this
     platform the honest answer is "that is not how it starts" -- `jobOps`
     provides `startableGone` so nobody has to infer it from a null. */
  if ((platform || process.platform) === 'win32') {
    // Resolve the world here so the job carries a CONCRETE id: jobOps' win32 acts pass it back to
    // win32job (disable/end/enable), which would otherwise re-derive the task from currentWorldId()
    // and hit the booted world's task -- wrong whenever the caller names a non-current world (#2935).
    const wid = worldId === undefined ? launchidentity.currentWorldId() : worldId;
    return win32JobFrom(clean, wid, win32job.status(clean, wid));
  }
  return jobForOther(clean, platform, worldId);
}
/* kosmos#9403: jobFor's win32 answer without holding the board's thread: the same lookup through win32job.statusAsync
   (its own seam, test refusal and memo), joined by the same win32JobFrom. */
async function jobForWin32Async(name, worldId) {
  const clean = create.cleanName(name);
  const wid = worldId === undefined ? launchidentity.currentWorldId() : worldId;
  return win32JobFrom(clean, wid, await win32job.statusAsync(clean, wid));
}
/* What a win32 task lookup says about this name's job (jobFor's win32 arm, shared with jobForWin32Async). */
function win32JobFrom(clean, wid, st) {
  /* kosmos#8177: Task Scheduler ignores letter case, so `Cai` finds `cai`'s task, and counting it made plan('Cai') ok
     and a removal answer "removed" while `cai` kept running (the false success #8112 fixes on the Mac). Every task
     Kosmos registers is named from a machine name, and a machine name is lowercase (create.NAME_RE, enforced by
     installJob since agents were first built), so a name with a capital letter has no task of its own: whatever
     schtasks found for it is another agent's. Decided by the name alone, so it holds whatever the folder is called
     (renamed `cai` to `Cai` in Explorer), wherever it is recorded, in every world, and however schtasks prints it. */
  if (st.registered && clean !== clean.toLowerCase()) return null;
  return st.registered ? { label: win32job.taskName(clean, wid), plist: null, ours: true, worldId: wid } : null;
}
/* jobFor for every platform but win32. */
function jobForOther(clean, platform, worldId) {
  if ((platform || process.platform) === 'linux') {
    const wid = worldId === undefined ? launchidentity.currentWorldId() : worldId;
    const lj = require('./linuxjob');
    const unit = lj.unitPath(clean, wid);
    if (fs.existsSync(unit)) {
      // review 32: plist stays null; a .service path in the field Mac readers take as a launchd plist is a trap.
      return { label: lj.unitName(clean, wid), unit, plist: null, ours: true, worldId: wid };
    }
    return null;
  }
  const candidates = [
    { label: create.serviceLabel(clean, worldId), plist: create.plistPath(clean, worldId), ours: true },
  ];
  /* 🛑 THE LEGACY `com.<name>.discord` JOB IS KOSMOS 1'S, AND THIS IS THE ONE PLACE
     THAT SAYS SO (#1704). Its label carries no world key, so it predates every named
     Kosmos and belongs to the default one's fleet. Offered in a named Kosmos, a
     Remove there switched it off (and a Restore switched it back on) whenever that
     world had no keyed plist of its own for the name: a half-failed create, a
     same-name import, or a plist deleted by hand. So a named Kosmos never sees it. */
  if (launchidentity.isDefaultWorld(worldId === undefined ? launchidentity.currentWorldId() : worldId)) {
    candidates.push({
      label: `com.${clean}.discord`,
      plist: path.join(path.dirname(create.plistPath(clean)), `com.${clean}.discord.plist`),
      ours: false,
    });
  }
  // ⚠️ `existsExactly`, not `existsSync`: see its note. A case-variant spelling
  // resolves to the REAL agent's plist here and then every step below acts on
  // the variant, disabling a launchd label that does not exist while the real
  // agent keeps running.
  return candidates.find((c) => existsExactly(c.plist)) || null;
}

/**
 * Which session, if any, this removal may end.
 *
 * ⚠️ FOUR ANSWERS, and every one of them is a different thing to tell a person.
 * An earlier version returned `null` for both "nothing is running" and "a
 * session exists under this name but we cannot tie it to this agent", and the
 * caller then recorded the step as done with the note "it was not running".
 * That is this codebase's own defect class — an assertion about a state nobody
 * checked — sitting in the sentence that tells somebody their agent has been
 * stopped. A shape with a `kind` on it cannot be collapsed by accident the way
 * two falsy values can.
 */
const FOUND = { NONE: 'none', OURS: 'ours', UNTIED: 'untied', UNKNOWN: 'unknown' };

function sessionFor(name) { return driveSync(sessionForSteps(name)); }
/* #6173: as steps, so the async driver reads the panes without blocking (status.paneRosterAsync). */
function* sessionForSteps(name) {
  const clean = create.cleanName(name);
  try {
    const card = (yield { roster: true }).find((p) => p.sessionName === clean);
    if (!card) return { kind: FOUND.NONE, session: null };
    /**
     * ⚠️ NO FALLBACK TO THE AGENT'S NAME, and this is the one place in the
     * module that used to have one (`card.session || clean`).
     *
     * `session` is what gets killed. Falling back to `clean` means that if the
     * roster ever hands back a card without one, the kill targets a session
     * NAMED after the agent rather than the session the board tied to it -- and
     * because `kill-session` exit 1 and `has-session` exit 1 both read as
     * "gone", the removal would then report REMOVED over an agent still
     * running, or end something that merely shares the name. `paneRoster`
     * always sets `session` today, so the fallback was unreachable; it was also
     * the only spot here that failed OPEN, and an unreachable fail-open is
     * exactly the kind that becomes reachable later without anyone noticing.
     * An unknown is an unknown.
     */
    if (!card.session) return { kind: FOUND.UNKNOWN, session: null };
    if (!card.isNamedOurs) return { kind: FOUND.UNTIED, session: card.session };
    return { kind: FOUND.OURS, session: card.session };
  } catch {
    // ⚠️ Cannot ask tmux. That is NOT "nothing is running" — it is an unknown,
    // and the caller must treat it as one rather than proceeding as if the
    // agent were already stopped.
    return { kind: FOUND.UNKNOWN, session: null };
  }
}

/**
 * Files an agent as removed, and answers whether the filing stuck.
 *
 * ⚠️ ONE writer, used by the success path AND by the partial where the job was
 * disabled but not unloaded. A removal with no record is the single state with
 * no way back — no row in the removed list, so no Restore button, so the only
 * route is the manual launchctl recipe this product exists to spare people. A
 * second copy of this for the partial path would have been the obvious way to
 * write it, and the obvious way for the two to drift.
 */
function recordRemoval(clean, job, stopped, shownAs, leftRunningByChoice) {
  if (DRY_RUN && !runner) return true;
  /* #2323: a removed agent's sender token must stop working. Revoke it here --
     the ONE point every removal-commit path reaches (recordAndSay's partials and
     the full-success path both call recordRemoval; the "nothing changed" abort
     does not). Without this a removed agent that is still beating keeps
     authenticating via resolveAgentSender's paneless arm (token + liveness) and
     keeps reporting as itself -- permanently for a REMOTE agent, whose process
     removal cannot stop. sendertoken's own header mandates it: "A caller that
     recreates or deletes an agent MUST call revoke()"; create.js (recreate) and
     delete-leftover.js (delete) already do, and REMOVE is the same lifecycle
     event. Keyed on `clean`, the same name the token is minted under, so
     sendertoken's safeKey resolves to the same file. Before the UNREADABLE check
     below so a half-removed agent (job disabled, record write failed) still loses
     its token. Restore does not need to un-revoke: a local agent re-mints on
     relaunch, a remote one is re-issued by the operator. Best-effort: a revoke
     fault must not break a removal (the module's posture). */
  /* Best-effort but NOT silent. Blocking the removal on a revoke fault would be
     wrong -- it would strand a half-removed agent -- so the removal proceeds. But
     a revoke that FAILS (a throw, or an ok:false from a busy lock / a non-ENOENT
     unlink error) leaves the token file alive, and a still-beating removed agent
     would keep authenticating with removal reporting REMOVED and no signal. So a
     failure is LOGGED distinctly (the posture sendertoken itself uses for its
     #1916 fail-opens), giving an operator the one line that says the token
     outlived the removal. */
  let revoked;
  /* #4006: and its disruption record, so a failed restart does not outlive the agent onto a new one of that name. */
  try { disruption.clear(clean); } catch { /* best-effort, like the revoke */ }
  try { require('./crashloop').forget(clean); } catch { /* #5154 review 1: a removed agent's runs go with it */ }
  try { require('./heldclaude').forget(clean, { removed: true }); } catch { /* kosmos#10781: and which Claude Code it last started on */ }
  try { require('./observed').forgetAgent(clean); } catch { /* #5959 slice 2: nor the old name's last-seen time */ }
  try { require('./stuckterminal').forget(clean); } catch { /* #5154 slice C: and its stuck-terminal anchor, so a recreate never inherits the old clock */ }
  try { require('./toolloop').forget(clean); } catch { /* #6071: nor a run of repeated tool failures */ }
  try { require('./ownbounds').forget(clean); } catch { /* #5154 slice B: and its own-bound give-up episodes */ }
  try { require('./liveness').forget(clean); } catch { /* #5957 slice 3: and its last report */ }
  try { require('./instructionadds').forget(clean); } catch { /* #5293 review 1: and its waiting addition and Undo record */ }
  try { require('./instructionreread').forgetMarks(clean); } catch { /* kosmos#8416: and the marks of what it was told */ }
  try { require('./instructionreread').forgetBody(clean); } catch { /* kosmos#8916 item 4: and the .changes sidecar beside the seen copy */ }
  try { revoked = sendertoken.revoke(clean); } catch (e) { revoked = { ok: false, because: (e && e.message) || 'threw' }; }
  if (!revoked || revoked.ok !== true) {
    console.error('#2323: removed ' + clean + ' but could NOT revoke its sender token'
      + ((revoked && revoked.because) ? ' (' + revoked.because + ')' : '')
      + '; a still-beating agent could keep authenticating until the token is cleared.');
  }
  const existing = readRemovedForWrite();
  // ⚠️ Refuse rather than overwrite. Answering `false` costs this one agent its
  // Restore button and says so; overwriting costs every OTHER removed agent
  // theirs, silently.
  if (existing === UNREADABLE) return false;
  const list = existing.filter((r) => r.name !== clean);
  list.push({
    name: clean,
    /**
     * ⚠️ WHAT THE BOARD CALLED IT, captured HERE rather than re-derived when
     * the removed list is drawn.
     *
     * The list is the one screen showing agents that have no card, so a row
     * reading `claudebot` for the agent the confirmation called `Splinter` is
     * an undo path the person cannot recognise -- for exactly the pre-existing
     * agents this feature was rebuilt to support. Re-deriving it at draw time
     * would not work either: the display name is parsed out of the agent's
     * instruction file, which is still on disk but may have been edited, or
     * the folder renamed, in the days since. What was on the card when they
     * pressed the button is the thing that makes the row recognisable.
     */
    shownAs: shownAs || clean,
    removedAt: new Date().toISOString(),
    /**
     * ⚠️ WHETHER THE AGENT ACTUALLY STOPPED, and the board reads it.
     *
     * Two requirements pulled in opposite directions here and both were right.
     * A half-removal needs a RECORD, or there is no Restore button and no way
     * back. But a half-removal is exactly the case where the agent may still be
     * running, and hiding a running agent is the thing this codebase refuses to
     * do above all others.
     *
     * They only conflict while "recorded" and "hidden" are the same fact. They
     * are not: the record says Kosmos was asked to remove this, and this flag
     * says whether it managed to. A partial is listed as removed — so it can be
     * put back — and stays ON the board, because it may still be going, which
     * is precisely what the card is for.
     */
    stopped: stopped !== false,
    /* #2651: THE ONE STATE `stopped` CANNOT EXPRESS. `stopped:false` means "we
       did not stop it, so keep the card, it may still be going" -- the partial
       case. The untied-override is the opposite intent on the same stop-state:
       we deliberately did NOT stop the session (it is a teammate's process we
       cannot tie to the card), yet the person asked to clear the card anyway.
       So the card must HIDE while `stopped` stays false (the session genuinely
       is not stopped, which engine/messages.js correctly reads). A separate
       flag carries "hide it even though we left it running", read only by the
       board-visibility predicate `hidesCard`, never by the stop-state readers. */
    leftRunningByChoice: leftRunningByChoice === true,
    // ⚠️ What RESTORE needs, captured at removal rather than re-derived later.
    // By then the plist may be gone, or a different one may have taken its
    // place, and restoring the wrong job is worse than not restoring at all.
    label: job ? job.label : null,
    plist: job ? job.plist : null,
    ours: job ? job.ours : null,
  });
  /**
   * ⚠️ CANNOT THROW OUT OF HERE, and this is the one call in `remove` that is
   * not already inside `step`.
   *
   * `writeRemoved` does mkdir + write + rename, any of which can fail
   * (permissions, a full disk, a `removed.json` that is somehow a directory).
   * On the partial paths this is called AFTER the job has been disabled and
   * booted out -- so a throw escaping here leaves the agent stopped, disabled,
   * and with no record: no row on the removed list, so no Restore button, so
   * the only way back is the manual launchctl recipe this product exists to
   * spare people. That is the single state with no way out, reached by an
   * exception rather than by any decision.
   *
   * Answering `false` instead lets each caller report a PARTIAL that says so.
   */
  try {
    writeRemoved(list);
  } catch {
    return false;
  }
  forgetPendingStart(clean);
  // #4624: room posts held for it are not told to a later agent of the same name.
  try { require('./roomhold').forget(clean); } catch { /* best-effort; the posts are in the room */ }
  return isRemoved(clean);
}

/* #1704 PR4 review round 3 (10): a removed agent comes off its Kosmos's list of
   agents to start (world-starts.json: one a switch paused, or one an import copied
   in that has not started yet). The start pass already skips removed names, but
   until it runs the settings pane listed the agent as waiting, and a restore before
   then would have started it. Required at call time: worldstarts requires this
   module, so a top-level require would be a cycle. */
function forgetPendingStart(clean) {
  try { require('./worldstarts').forgetEntries([clean]); }
  catch (err) { process.stderr.write(`Kosmos removed ${clean} but could not take it off its list of agents to start (${(err && err.code) || 'unknown'}); the next start pass skips it.\n`); }
}

/**
 * Whether the board should hide this agent.
 *
 * ⚠️ NOT the same question as `isRemoved`, and keeping them apart is the whole
 * point. `isRemoved` asks whether Kosmos was asked to remove this agent, which
 * is what puts a Restore button on screen. This asks whether it actually
 * stopped, which is what may take a card off the board. A removal that half
 * worked answers yes to the first and no to the second: it is recoverable AND
 * still visible, because it may still be running.
 */
function isHidden(name) {
  const clean = create.cleanName(name);
  return hidesCard(readRemoved().find((x) => x.name === clean));
}

/**
 * Whether a removed-list RECORD should take its agent's card off the board.
 *
 * ⚠️ THE ONE PREDICATE, so the six places that ask it cannot drift (server.js
 * re-implemented `stopped !== false` inline five times; #2651 added a second
 * clause and every one of them had to learn it). A card hides when the agent
 * actually stopped (`stopped !== false`), OR when the person chose to clear an
 * untied card off their board while its session was deliberately left running
 * (`leftRunningByChoice`). `stopped:false` alone still means "keep the card, it
 * may be running" -- the partial case -- so the override needs its own flag
 * rather than overloading the stop-state, which engine/messages.js reads with
 * the opposite meaning (a session left running IS not-stopped, correctly).
 */
function hidesCard(r) {
  return Boolean(r) && (r.stopped !== false || r.leftRunningByChoice === true);
}

/* kosmos#8112: whether THIS spelling has its own folder. A folder recorded in the agent's profile does not carry the
   spelling in its path: the profile is keyed on store.safeKey (lowercased), so workerDir('Cai') returns cai's recorded
   folder and existsExactly on it is true. So a recorded folder proves a spelling only when
     - it is the profile's connectedAs (written at connect, untouched by a rename), or, for a profile written before
       connectedAs existed: its displayName is exactly it; a displayName that is another spelling of the same key
       leaves it to the job under the lowercase name; otherwise the lowercase key form proves it; and
     - no startup job is under the lowercase machine name when the spelling differs from it (an adopted `cai` shown
       as "Cai" has its job under `cai`, which proves cai, so "Cai" is a variant).
   An agent whose folder is not recorded is named by its folder, as before. */
function folderIsExactly(clean, platform) {
  if (!create.agentDirRecorded(clean)) return existsExactly(create.workerDir(clean));
  let prof;
  try { prof = store.readProfile(clean); } catch { return false; }
  let key;
  try { key = store.safeKey(clean); } catch { return false; }
  /* Review 2: connectedAs (written at connect) is the spelling, and a rename never changes it. */
  if (typeof prof.connectedAs === 'string' && prof.connectedAs) {
    if (prof.connectedAs !== clean) return false;
  } else {
    /* Review 4: a profile written before connectedAs. A full connect took displayName from the instructions ("Casey
       Jones") while the name is the folder name (casey, lowercase by NAME_RE); a register-only connect wrote the typed
       name as displayName. So: displayName equal to it proves it; a displayName that is only a case variant of it
       refuses it (the variant this card is about); otherwise the lowercase key form proves it. */
    const shown = typeof prof.displayName === 'string' ? prof.displayName : '';
    if (shown !== clean) {
      let shownKey = null;
      try { shownKey = shown ? store.safeKey(shown) : null; } catch { shownKey = null; }
      if (shownKey === key) {
        /* Review 5: the display name is another spelling of this same key ("April" for april, or "orch.main" for
           orchmain). The profile cannot say which spelling is the agent's: an old full connect (april, shown "April")
           has its job under the lowercase name, an old register-only agent ("orch.main") has none. So the job decides. */
        if (!(clean === key && jobFor(clean, platform))) return false;
      } else if (key !== clean) {
        return false;
      }
    }
  }
  return !(key !== clean && jobFor(key, platform));
}

/**
 * Whether there is anything here to remove: a folder, a startup job, or a
 * session on the board. Any one is enough.
 */
function exists(clean, platform) {
  if (jobFor(clean, platform)) return true;
  // ⚠️ Exact spelling again. Without it `exists('CASEY')` is true because
  // `casey`'s folder answers, and the removal proceeds under the wrong name.
  if (folderIsExactly(clean, platform)) return true;
  /**
   * ⚠️ An unreachable tmux is UNKNOWN, and the caller says so in those words.
   * Returning a bare false here made `plan` answer "we cannot find an agent
   * called X" — an assertion of absence derived from a question that was never
   * asked, under a comment claiming it did the opposite.
   *
   * ⚠️ MOSTLY PRE-EMPTED NOW, and the comment above would otherwise read as
   * live. `plan` asks the roster for the ownership tie BEFORE calling this and
   * refuses on a throw there, so in practice an unreachable tmux is caught one
   * step earlier. What reaches here is the narrow race where the roster
   * answered once and then stopped. Kept because it fails closed and the race
   * is real; described accurately rather than left implying it is the main
   * path.
   */
  const found = sessionFor(clean);
  if (found.kind === FOUND.OURS || found.kind === FOUND.UNTIED) return true;
  return found.kind === FOUND.UNKNOWN ? UNKNOWN : false;
}

/** Neither "it is there" nor "it is not": we could not ask. */
const UNKNOWN = Symbol('unknown');

/* ── what removing would do ──────────────────────────────────────────────── */

/**
 * The confirmation's content.
 *
 * ⚠️ Deliberately NOT a list of consequences. An earlier version enumerated the
 * job, the session and the startup entry, and Josh was right that every line of
 * it describes our implementation rather than their decision. The person is
 * choosing whether to see this agent in Kosmos. The one thing they might fear —
 * that their files are going — is answered, and nothing else is said.
 *
 * ⚠️ The question NAMES the agent. On a machine whose board includes the agents
 * the operator is talking to, an unnamed "are you sure?" is the same dialog for
 * a demo and for their project manager.
 */
/**
 * Can this name be acted on SAFELY? Not: would we have let somebody create it.
 *
 * ⚠️ `create.nameProblem` is the CREATION rule and it is the wrong test here.
 * Removal acts on names the product did not choose: the roster admits any tmux
 * session running Claude, whatever it is called, so a default `tmux new`
 * session `0`, a session called `Notes`, or one named `orch.main` all draw
 * cards. Running them through the creation rule refused the removal with advice
 * nobody can act on — "use lower case, so the name is the same everywhere it
 * appears", printed under "Remove this agent" about an agent nobody is naming.
 * That contradicts the one thing the README promises about this feature: the
 * board shows every agent on this machine, and managing the ones you already
 * have is the point.
 *
 * What removal actually needs is that the name cannot escape a path or bend a
 * command. It is interpolated into a worker directory, a plist filename, a
 * launchd label and a tmux target, so those are what this checks — and nothing
 * else. Every argument goes out through `execFileSync` with an array, so there
 * is no shell to quote for; the risk is path traversal and a name that reads as
 * an option.
 */
function unsafeToActOn(name) {
  if (!name) return 'we have no name to look up';
  // Path separators and NUL would let a name reach outside its own directory.
  if (/[/\\\0]/.test(name)) return `${name} is not a name we can act on safely`;
  // `.` and `..` are directories, not agents.
  if (name === '.' || name === '..') return `${name} is not a name we can act on safely`;
  // A leading dash reads as a flag to launchctl and tmux alike.
  if (name.startsWith('-')) return `${name} is not a name we can act on safely`;
  /* #1704: the separator of a launch KEY (`<name>+<world>`). No agent name can hold
     it (create's NAME_RE), so a name that does is another Kosmos's key, and acting
     on it would reach that Kosmos's agent from this board. */
  if (name.includes(launchidentity.WORLD_SEPARATOR)) {
    return `${name} names an agent in another Kosmos, so we cannot act on it from this one`;
  }
  // Long enough for any real session, short enough not to be a filesystem
  // problem in its own right.
  if (name.length > 200) return 'that name is too long for us to act on';
  return null;
}

/**
 * kosmos#8109: the name a person or agent copied from `kosmos agent list` (an agent's display name, such as "Cai")
 * resolved to the agent it names (machine name `cai`), so Remove finds it. Called only by the plan route (GET, with
 * `?resolve=1`); the DELETE route acts on the exact name it is sent and never resolves.
 *
 * `listed` is the board's own card list, as `agent list` prints it: [{ name: <machine name>, shown: <display name> }]
 * (server.js `cardsForResolve`: live cards and the survey's stopped ones, removed agents and the setup guide left
 * out). The cards are the ONLY candidates (kosmos#8113), so the names that can match are exactly the names the list
 * printed: a folder the list does not show can neither make a listed name ambiguous nor be reached by its display
 * name. Anything but an array (`null` when the route could not read the cards) resolves nothing.
 *
 * Returns the name unchanged when the agent with that exact name (folder, job or session) is on the cards or is the
 * only match, when the board cannot be read, or when no single card matches. An exact agent NOT on the cards counts as
 * one more match, so a listed card with the same name makes it ambiguous. Otherwise it returns the machine name of the ONE card whose machine name or display
 * name equals it, ignoring case. Two matches resolve to nothing (`ambiguous` lists them), so the refusal never names
 * a different agent as if it were the one asked for.
 */
function resolve(name, platform, listed) {
  const asGiven = { name, ambiguous: [], shown: {} };
  if (!Array.isArray(listed)) return asGiven;
  let clean;
  try { clean = create.cleanName(name); } catch { return asGiven; }
  if (!clean || unsafeToActOn(clean)) return asGiven;
  // An agent with this exact name (folder, job, or a session; an unknown session also counts, so it fails closed).
  let exact = folderIsExactly(clean, platform) || Boolean(jobFor(clean, platform));   // kosmos#8112: a recorded folder is no spelling
  if (!exact) {
    let found;
    try { found = sessionFor(clean); } catch { return asGiven; }
    exact = found.kind !== FOUND.NONE;
  }
  // On the cards, the exact name wins over another card's display name (test: "an exact folder name wins"). NOT on the
  // cards (an agent the list hides, such as the setup guide, whose folder `Josh` is also its display name), it is one
  // more candidate: if a listed card answers to the name too, the name is refused as ambiguous rather than acting on
  // the hidden agent the person never saw (kosmos#8113 review 3; test: "a hidden agent's exact name").
  if (exact && listed.some((c) => c && c.name === clean)) return { ...asGiven, exact: true };   // kosmos#9818: exact says the name is an agent's own
  const want = clean.toLowerCase();
  const hits = exact ? [clean] : [];
  const displayOf = {};
  // An unsafe name still counts, so it can make a name ambiguous, but is never resolved to.
  for (const card of listed) {
    const machine = card && typeof card.name === 'string' ? card.name : '';
    if (!machine) continue;
    const shown = card.shown == null ? null : String(card.shown);
    if (machine.toLowerCase() === want || (shown && shown.trim().toLowerCase() === want)) {
      if (!hits.includes(machine)) { hits.push(machine); displayOf[machine] = shown; }
    }
  }
  if (hits.length === 1) {
    if (exact) return { ...asGiven, exact: true };   // only the exact agent answers: act on the name as given
    if (unsafeToActOn(hits[0])) return asGiven;
    return { name: hits[0], ambiguous: [], shown: {} };
  }
  return hits.length > 1 ? { name, ambiguous: hits.sort(), shown: displayOf } : asGiven;
}
/* The refusal for a name two or more agents answer to: it names the folders, so the person can pick one. */
function ambiguousRefusal(asked, folders, shown) {
  // Each folder with the name it is shown by, so the person can tell which is which (test: "two agents answer to").
  const seen = (f) => (shown && shown[f] && shown[f] !== f ? `${f}, shown as ${shown[f]}` : f);
  return { ok: false, because: `more than one agent is called ${asked} (${folders.map(seen).join('; ')}); remove it by one of those names` };
}

function plan(name, platform) {
  const clean = create.cleanName(name);
  const problem = unsafeToActOn(clean);
  if (problem) return { ok: false, because: problem };
  /**
   * ⚠️ WHAT TO CALL IT ON SCREEN, resolved once and used by every sentence
   * below — the refusals as well as the question. See the note above the return
   * for why this is the display name and not the session name; a refusal shown
   * on Splinter's own screen reading "claudebot has already been removed" has
   * the same problem as the confirmation did.
   */
  const shown = status.readIdentity(clean).displayName || clean;
  /**
   * ⚠️ `isHidden`, NOT `isRemoved`, and the difference is a retry.
   *
   * A removal that half worked leaves a record, so keying this on "is there a
   * record" refused the second attempt — the person is looking at an agent
   * still running under a message telling them it could not be stopped, and the
   * only button offered answers "it has already been removed". Refuse when it
   * is genuinely gone; let them try again when it is not.
   */
  if (isHidden(clean)) {
    return { ok: false, because: `${shown} has already been removed from Kosmos.` };
  }
  /**
   * ⚠️ A CARD WE CANNOT TIE TO THIS NAME MUST NOT HAND OVER THIS NAME'S JOB.
   *
   * This is the same defect this branch already fixed for every other
   * name-keyed write, reopened on the most dangerous one. The removal routes
   * were added afterwards and were never brought under the gate.
   *
   * The harm, measured on the shape of this fleet: the real `claudebot-discord`
   * is not currently up, and somebody has an ordinary `tmux new -s claudebot`
   * running Claude — no `-discord` suffix, no claim, so the board draws it as an
   * UNTIED card named `claudebot`. The detail screen offers "Remove this
   * agent…", and `jobFor('claudebot')` resolves to the REAL agent's
   * `com.claudebot.discord.plist`. Removing the bystander's scratch session
   * would disable and boot out the operator's actual project manager.
   *
   * ⚠️ IT HAS TO BE HERE, NOT IN `sessionFor`. That check exists and is right,
   * but it is not consulted until after `disable` and `bootout` have already
   * run — so by the time the untied session is noticed, the damage is done. The
   * question "is this name mine to act on" belongs before the first command.
   *
   * ⚠️ AND IT DOES NOT NARROW THE FEATURE. A pre-existing agent is
   * `isNamedOurs` through the `-discord` arm and a Kosmos-made one through its
   * claim, so every agent this is meant to manage still passes. What it refuses
   * is a card the board itself will not vouch for.
   *
   * Fails CLOSED: `paneRoster` throws when tmux cannot be asked, and "I could
   * not check whether this name is yours" is not permission to disable a job.
   */
  let tie;
  try {
    tie = status.paneRoster().find((c) => c.sessionName === clean) || null;
  } catch {
    return {
      ok: false,
      because: `we could not check which agent ${shown} refers to right now, so we have not offered to remove it. Try again in a moment.`,
    };
  }
  if (tie && tie.isNamedOurs !== true) {
    return {
      ok: false,
      /* #2651: MACHINE-READABLE so ONLY this refusal is overridable. A person
         whose board carries a residual/auto-imported card whose session Kosmos
         cannot tie to it (a teammate's test agent on a shared Mac, a bare-named
         session with no `-discord` suffix) is stuck: the safety gate rightly
         will not STOP a process it cannot prove is this agent, so removal is
         refused and the card cannot be cleared. `untied` lets the caller offer a
         user-initiated override that removes the CARD (records the removal, hides
         it) WITHOUT stopping the session -- the safe half of the act, which is
         all the person needs to declutter their board. Every OTHER refusal above
         and below stays unmarked, so the override can never reach them. */
      untied: true,
      because: `something called ${clean} is already running, and we cannot confirm it is this agent. `
        + 'Kosmos will not stop it, because doing so could stop the wrong thing.',
    };
  }
  /**
   * ⚠️ THERE HAS TO BE SOMETHING THERE TO REMOVE.
   *
   * Without this, any name at all could be "removed": no folder, no job,
   * nothing running, and the answer was still a completed removal that wrote a
   * record. Nothing prunes those, and the board filters on them — so a name
   * removed in error, or typed into the URL, silently hid a REAL agent created
   * under that name later, with no card and nothing on screen to explain it.
   *
   * `exists` is deliberately generous: a folder OR a job OR a running session
   * all count. Requiring all three would refuse the half-set-up agents this
   * feature is most useful for.
   */
  const there = exists(clean, platform);
  if (there === UNKNOWN) {
    return { ok: false, because: `we could not check whether ${shown} is still there, so we have not offered to remove it. Try again in a moment.` };
  }
  if (!there) {
    /**
     * ⚠️ SAYS THE NAME THEY ASKED FOR, not `shown`. Everywhere else the display
     * name is the friendlier of two true names for one agent -- but here there
     * is no agent, so `shown` is whatever `readIdentity` picked up reading a
     * case-insensitive path, and it would name a DIFFERENT, living agent:
     * "we cannot find an agent called casey" in answer to a request for CASEY,
     * while casey is on the board. The one refusal that must use the requested
     * spelling is the one that says nothing by that name is here.
     */
    return { ok: false, because: `we cannot find an agent called ${clean}.` };
  }
  /**
   * ⚠️ THE QUESTION USES THE NAME ON THE CARD, NOT THE NAME ON THE MACHINE.
   *
   * These are the same string for every agent Kosmos creates and differ for
   * exactly the pre-existing ones this feature was rebuilt to cover. The board
   * shows `Splinter`; the session is `claudebot`. Naming the machine one asks
   * somebody whether they are sure about removing an agent **they have never
   * seen that name for** — which defeats the entire reason Josh asked for the
   * confirmation to be named: *"so they really understand what they are doing."*
   *
   * ⚠️ And it is the SAME display-versus-session split that produced a blocker
   * on this branch already, pointing the other way: the board filtered on the
   * display name while a removal recorded the session name. The rule that comes
   * out of both: **act on the session name, speak the display name.** Nothing
   * below this line acts on `shown`; it is only ever said.
   *
   * `readIdentity` falls back to the session name when it cannot read one, so
   * the worst case is the plainer of two true names, never a wrong one.
   */
  return {
    ok: true,
    name: clean,
    // What to CALL it on screen. The buttons use this too, so a confirmation
    // cannot say "Splinter" above a button reading "Remove claudebot".
    label: shown,
    question: `Are you sure you want to remove ${shown} from Kosmos?`,
    reassurance: 'Removing is not deleting. Its files will not be deleted.',
    // What the person is deciding, in two columns (#407, the Saturday design).
    // The jobless arm differs on one line only: Kosmos cannot start that one
    // again, so "put it back" is not on offer and the list must not imply it.
    loses: jobFor(clean, platform)
      ? ['Its place on the board', 'Starting again on its own, until you put it back']
      : ['Its place on the board', 'Running, and Kosmos cannot start it again for you'],
    keeps: ['Its folder, on this computer', 'Its instructions', 'Everything it has written'],
    /**
     * ⚠️ THE HINT ON THE DETAIL SCREEN, and it comes from here for the same
     * reason the question does.
     *
     * The browser composed this sentence itself, which contradicts the rule
     * stated directly above the confirmation code in that file -- and it was
     * WRONG for an agent with no startup job, promising to stop something
     * starting again when there is nothing to stop. Any sentence describing
     * what removal will do has to be written where the code that does it lives,
     * or the two drift, and this one already had.
     */
    /**
     * ⚠️ "YOU CAN PUT IT BACK" IS A CLAIM RESTORE CANNOT KEEP FOR A JOBLESS
     * AGENT, and it was on the very sentence that makes a light confirmation
     * honest.
     *
     * Restore re-enables a launchd job. It does not start a tmux session. For
     * an agent with a job that is the same thing; for one without -- a
     * hand-started session, which `isNamedOurs` admits -- there is nothing to
     * re-enable, so putting it back on the list produces no card and nothing
     * will make one. Nothing is lost, because nothing is deleted; but the
     * reassurance was describing an undo that does not exist.
     */
    hint: jobFor(clean, platform)
      ? 'It stops running and leaves the board, and Kosmos stops it starting again; you can put it back. '
        + 'Its folder, its instructions and everything it has written stay on this computer. '
        + 'Removing is not deleting.'
      : 'It stops running and leaves the board. '
        + 'It is not set to start on its own, so Kosmos cannot start it again for you; '
        + 'you would start it the same way you did the first time. '
        + 'Its folder, its instructions and everything it has written stay on this computer. '
        + 'Removing is not deleting.',
  };
}

/* ── doing it ────────────────────────────────────────────────────────────── */

/**
 * ⚠️ SAYS SO WHEN NOTHING ACTUALLY HAPPENED.
 *
 * `AGENT_WORKFORCE_DRY_RUN=1` with no injected runner is exactly the failure
 * the note on `DRY_RUN` describes -- every command answers success and every
 * write short-circuits, so a removal reports REMOVED having done nothing at
 * all. That default was moved out of the module for precisely this reason, and
 * the env var can still reproduce it. It stays (it is a real dev affordance),
 * but it no longer looks identical to a real removal: the outcome carries a
 * marker and the sentence says it out loud, so a screen or a route cannot pass
 * it off as work.
 */
function markDryRun(result) {
  if (!(DRY_RUN && !runner)) return result;
  // ⚠️ A refusal is already honest -- nothing was going to happen. Every OTHER
  // outcome describes work, and in this mode no work occurred.
  if (!result || result.outcome === OUTCOME.REFUSED) return result;
  return {
    ...result,
    dryRun: true,
    because: `${result.because} (Nothing actually happened: this board is running in dry-run.)`,
  };
}

function removeInner(name, { tmuxBin, platform, force } = {}) {
  const intent = plan(name, platform);

  /* #2651: THE USER-INITIATED "CLEAR THE CARD, LEAVE THE SESSION RUNNING"
     OVERRIDE. It is OFFERED (web) only on the untied refusal -- a residual /
     auto-imported card whose session Kosmos cannot tie to it (a teammate's test
     agent on a shared Mac, a bare-named session with no `-discord` suffix),
     where the safety gate rightly will not STOP a process it cannot prove is
     this agent, so the card cannot be cleared the ordinary way. The override
     records the removal (which hides the card via `leftRunningByChoice`) and
     runs no tmux/launchd command -- the engine test pins this by asserting the
     recorded command list is empty.

     ⚠️ ONE SIDE EFFECT, and it is deliberate rather than a contradiction of the
     button: `recordRemoval` revokes the agent's sender token (#2323, every
     removal-commit path does), so a cleared card stops reporting as a sender.
     For the in-scope case -- a local, pane-bearing residual -- this is invisible
     (reports authenticate via the pane arm, not the token) and a restore re-mints
     on relaunch. The SESSION itself keeps running untouched; "left running" is a
     statement about the process, which no command here stops.

     🛑 IT MUST NEVER STOP A SESSION -- that is the promise on the button ("this
     leaves the terminal session running"). So `force` is handled HERE, ABOVE the
     ordinary removal, and structurally cannot fall through to the stop/disable
     path below. This also closes a race the safety gate alone did not: the offer
     is made on a GET `plan()` and acted on later on the DELETE, and if the
     session became TIED in that window, re-running `plan()` here returns ok:true
     -- the OLD structure then fell through to the STOPPING removal, silently
     turning "leave it running" into a kill. A forced clear now leaves the
     session running whether the agent is untied or (now) tied; it stops nothing
     either way. It stays INERT on a refusal with nothing to clear (not-there,
     cannot-check, unsafe): those are not "leave it running" situations, so it
     returns the plain refusal and runs nothing.

     `job` is passed NULL on purpose: the untied card owns no launchd job we may
     touch, and even for a now-tied agent "leave it running" means we do NOT
     disable its job -- recording jobFor()'s resolution would let a later restore
     re-enable a job we never disabled, and for the untied case it could file a
     bystander's plist, the exact cross-agent hazard the gate exists for. */
  if (force === true && (intent.untied === true || intent.ok === true)) {
    const clean = create.cleanName(name);
    const shown = status.readIdentity(clean).displayName || clean;
    const kept = recordRemoval(clean, null, false, shown, true);
    if (!kept) {
      /* ⚠️ NOTHING WAS CLEARED. On this path the record write is the ONLY
         action -- there is no prior stop/disable step (unlike the ordinary
         partial, where real work happened before the write), and hiding the
         card is driven entirely by `leftRunningByChoice` on that record. So a
         failed write means the board is unchanged; do not say we cleared it. */
      return {
        outcome: OUTCOME.PARTIAL,
        steps: [],
        because: `we could not clear ${shown} from your board just now, because saving the change failed. Nothing was stopped, and its terminal session is still running. Please try again in a moment.`,
      };
    }
    return {
      outcome: OUTCOME.REMOVED,
      steps: [],
      /* The untied message names WHY the session was left (Kosmos cannot tie it
         to the card); the now-tied race message must NOT say "cannot confirm it
         is this agent" -- by then it can -- so it speaks to the person's choice. */
      because: intent.untied === true
        ? `we cleared ${shown} from your board. We left its terminal session running, because Kosmos cannot confirm it is this agent and will not stop a session it cannot tie to the card. Whoever owns that session can stop it where it runs.`
        : `we cleared ${shown} from your board and left its terminal session running, as you chose. Kosmos did not stop it; you can stop it from its terminal, or put the card back from the removed list.`,
    };
  }

  if (!intent.ok) {
    return { outcome: OUTCOME.REFUSED, because: intent.because, steps: [] };
  }

  const clean = intent.name;
  /**
   * ⚠️ WHAT TO CALL IT IN EVERY SENTENCE BELOW, and it is the DISPLAY name.
   *
   * `plan` already resolved this for the question the person was asked, and
   * the answers have to match it. Without this, the confirmation said "Remove
   * Splinter" and the outcome that came back said "we stopped claudebot from
   * starting again" -- one dialog, two names, and the second one a name they
   * have never seen on the board they clicked from. Same display-versus-session
   * split as everywhere else in this feature: act on `clean`, speak `shown`.
   */
  const shown = intent.label || intent.name;
  const tmux = tmuxBin || defaultTmux(platform);
  const steps = [];
  /* ⚠️ THE PLATFORM IS INJECTED, NOT READ, for the reason create.js states at its
     own win32 branch: a hard read of `process.platform` cannot be asserted from
     the fleet's Macs, and an unexercised win32 arm is precisely how every defect
     in this lane has survived. Defaults to the real platform, so production is
     unchanged. */
  const ops = jobOps(platform);
  const job = jobFor(clean, platform);
  /* kosmos#8112 review 5: whether this spelling owns the folder, decided once and used by the Codex step and the
     removed message. (Removal disables the job and touches no files, measured, so the job still proves an old agent
     when the message is written; one decision is simply one answer for both.) */
  const ownsFolder = folderIsExactly(clean, platform);
  /* 🔑 READ BEFORE ANYTHING IS TAKEN APART (#1414). The codex trust entry
     lives in the home the agent RAN in, and the only record of which home
     that was is `CODEX_HOME` inside the plist. Every step below exists to
     dismantle this agent, so this has to be read while the plist is still
     there. Not a codex agent means no step, which is the common case.

     🛑 AND THE HOME IS PASSED THROUGH EVEN WHEN IT IS NULL, WHICH IS THE
     WHOLE CORRECTION. My first version fired only when `configDir` was set,
     and I found the hole by removing an agent I had just created: THE CREATE
     PATH DOES NOT RECORD CODEX_HOME IN THE PLIST. It calls
     `trustCodexFolder(dir, configDir)` with configDir null, which falls back
     to the default home. So a CREATED OpenAI agent, the common case, wrote a
     trust entry that my step would have skipped.

     ⚠️ I had written "no fallback, because falling back caused #1313". That
     was the wrong lesson applied to the wrong direction. #1313 was a CHECK
     reading a different home than the WRITE used. Here the requirement is the
     opposite: the removal must fall back EXACTLY where the write fell back.
     `forgetCodexFolder` applies the same default-account resolution as
     `trustCodexFolder` -- and, since #2129, the same `agentDefaultAccount` flag,
     passed here as `!codexHome` exactly as the create path passes `!configDir` --
     so passing the value straight through keeps the pair symmetric by construction
     rather than by two copies agreeing. */
  let codexJob = false;
  let codexHome = null;
  try {
    const launched = create.readJob(clean);
    if (launched && launched.runner === 'codex') {
      codexJob = true;
      codexHome = launched.configDir || null;
    }
  } catch { codexJob = false; }

  /**
   * ⚠️ THE PARTIALS' LAST SENTENCE, and it has to be EARNED rather than
   * appended.
   *
   * Every partial below ends by telling the person they can put the agent back
   * from the removed list. That is only true if the record was actually
   * written. `recordRemoval` can fail -- the write is mkdir + write + rename,
   * and disks fill, permissions change -- and it used to be able to THROW,
   * which escaped `remove` entirely and took the process with it, leaving an
   * agent stopped, disabled and unrecoverable by an exception rather than by
   * any decision.
   *
   * Containing the throw is not enough on its own: a contained failure that
   * still printed "you can put it back from the removed list" would send
   * somebody to a screen with no row for them, which is the same lie in a
   * quieter voice. So the sentence is chosen from what actually happened.
   */
  /**
   * ⚠️ ONE WRITER for "the record failed, here is the way back". It was two --
   * `recordAndSay` named the launchd label and the final branch below named
   * nothing at all, which is how the one path where the agent also loses its
   * card ended up with the least information.
   */
  function recoveryRoute() {
    return job
      ? `It was set to start on its own as ${job.label}, and turning that back on is what undoes this.`
      : 'Nothing will start it again on its own. Its folder and everything in it is untouched.';
  }

  function recordAndSay(stopped) {
    const kept = recordRemoval(clean, job, stopped, shown);
    if (kept) return 'You can put it back from the removed list.';
    /**
     * ⚠️ The manual route only exists if there IS a job. Told an agent that
     * never had one that "its startup job is not present, and re-enabling that
     * is what undoes this", a person is being handed a recipe for a thing that
     * does not exist, at the exact moment they need a real one.
     */
    return 'We could not add it to the removed list either, so it will not appear there to be put back. '
      + recoveryRoute();
  }

  /**
   * ⚠️ WHAT WAS ACTUALLY DONE TO THE STARTUP JOB, and every partial below opens
   * with it.
   *
   * All three used to open with a flat "we stopped `<name>` from starting
   * again". That is true only when there WAS a job to disable. `exists()`
   * deliberately admits an agent on the strength of a running session alone --
   * a hand-started one, or one supervised by something that is not launchd --
   * and for those the branch above ran no command at all. The sentence then
   * reported an action nobody performed, which is the one defect class this
   * module's header says it exists to avoid, in the messages a person reads
   * when something has already half-happened.
   */
  const didToJob = job
    ? `we stopped ${shown} from starting again, but`
    : `${shown} was not set to start on its own, and`;

  function step(label, fn) {
    try {
      const r = fn();
      steps.push({ label, ok: r !== false });
      return r !== false;
    } catch {
      steps.push({ label, ok: false });
      return false;
    }
  }

  /**
   * ⚠️ THE JOB FIRST, AND `disable` BEFORE `bootout`.
   *
   * While the job is loaded, `KeepAlive` restarts the agent the moment its
   * session ends — so ending the session first only makes launchd put it back,
   * and the person watches the agent they removed reappear.
   *
   * And disable before bootout, because between the two there is a window where
   * the job is unloaded but still enabled, and a login in that window brings it
   * back. Disabling first closes it.
   */
  if (job) {
    /**
     * ⚠️ TWO STEPS, NOT ONE, because they fail differently and the difference
     * is what the person is told.
     *
     * As one step, a `disable` that succeeded followed by a `bootout` that
     * failed reported "we have left it alone. Nothing has changed" — while the
     * job WAS disabled and would not start at the next login. Worse, it
     * returned before the record was written, so the agent appeared on no
     * removed list, had no Restore button, and the only way back was the
     * manual launchctl recipe this product exists to spare people.
     */
    /* kosmos#9549: a sandboxed board removes nothing it did not create, and says why (win32job would refuse the
       disable too, but a refused act would read as "we could not"). Not sandboxed: null, no read. */
    const sbx = ops.win32 ? win32job.sandboxRefusal(clean, job.worldId) : null;
    if (sbx) return { outcome: OUTCOME.REFUSED, because: `${sbx.because}. Nothing has changed.`, steps, refusedBy: 'sandbox' };
    const disabled = step('stopped it starting again', () => ops.disable(clean, job));
    if (!disabled) {
      // Nothing was changed here, so this sentence is true.
      return {
        outcome: OUTCOME.PARTIAL,
        because: `we could not stop ${shown} from starting again, so we have left it alone. Nothing has changed.`,
        steps,
      };
    }
    const unloaded = step('stopped it now', () => ops.stopNow(clean, job));
    if (!unloaded) {
      /**
       * ⚠️ RECORD IT ANYWAY, then report the partial. The job is disabled, so
       * this agent IS half-removed and saying otherwise would be a lie — and a
       * removal with no record is the one state with no way back. Recording it
       * puts the Restore button on screen, which re-enables exactly this label.
       */
      return {
        outcome: OUTCOME.PARTIAL,
        because: `${didToJob} could not stop it right now, so it is still running. `
          + recordAndSay(false),
        steps,
      };
    }
  } else {
    // ⚠️ The LABEL does not claim work nobody did. Its three siblings (`hint`,
    // `didToJob`, restore's two endings) were each branched for exactly this
    // reason and this one was missed. Not visible in the browser today, which
    // ignores `steps` -- but the route ships them, so it is a sentence on the
    // wire asserting a job was stopped when there was none.
    /* ⚠️ ONE ROW OF THE COPY PATCH REVERTED, AND THEN SETTLED. Recorded
       because the reverted wording is a trap somebody will propose again.
       The patch rewrote this label from "it had no startup job to stop" to
       "there was nothing running to stop", which drops the referent (the JOB)
       and picks up the SESSION's. The step immediately after this one is
       labelled "closed its window", so for a jobless agent with a live session
       the list read:
           there was nothing running to stop   ok
           closed its window                   ok
       Two labels in one list stating opposite facts, on a wire the route ships.
       The old wording was jargon and that replacement was a contradiction. The
       wording below is the settled one: it loses "startup job" WITHOUT
       borrowing the session's words.

       📌 An earlier version of this comment survived that fix. Its "from"
       quote had been updated to the sentence that now ships while its
       "reverted, still needs a copy decision" framing stayed, so it told a
       reader that a settled row was still open and misquoted its own subject
       to do it. */
    steps.push({ label: 'it was not set to start on its own, so there was nothing to turn off', ok: true });
  }

  /**
   * ⚠️ Three worlds, not two: "nothing running", "a session we cannot tie to
   * this agent", and "we could not ask tmux at all". Collapsing the third into
   * the first is how a removal reports success over an agent that is still
   * going.
   */
  const found = sessionFor(clean);
  if (found.kind === FOUND.UNKNOWN) {
    // ⚠️ RECORDED FIRST, and the same goes for every partial below.
    //
    // By this line the job is disabled AND unloaded, so the agent is
    // half-removed whatever we say next. A half-removal with no record is the
    // one state with no way back: no row in the removed list, so no Restore
    // button, so the only route is the manual launchctl recipe this product
    // exists to spare people. The bootout partial above learnt this; these
    // three returns were left behind, and they are the ones a person actually
    // hits, because an unreachable tmux and an untied session are ordinary.
    return {
      outcome: OUTCOME.PARTIAL,
      because: `${didToJob} we could not check whether it is still running, so it may still be going. `
        + recordAndSay(false),
      steps,
    };
  }
  /**
   * ⚠️ A SESSION WE CANNOT TIE TO THIS AGENT IS NOT NOTHING.
   *
   * Something is running under this name and the board will not vouch that it
   * is this agent — so ending it could kill somebody else's work, and NOT
   * ending it means the removal did not stop what the person was looking at.
   * Neither is a success, and the only honest answer is to say precisely that
   * and leave the session alone.
   */
  if (found.kind === FOUND.UNTIED) {
    return {
      outcome: OUTCOME.PARTIAL,
      because: `${didToJob} something called ${found.session} is still running. `
        + 'We cannot confirm it is this agent, so we have left it alone. '
        + recordAndSay(false),
      steps,
    };
  }
  const session = found.session;
  if (found.kind === FOUND.OURS) {
    const sops = sessionOps(platform, tmux);
    const ended = step('closed its window', () => sops.end(session));
    if (!ended) {
      return {
        outcome: OUTCOME.PARTIAL,
        // kosmos#7451: why, when the platform said (Windows); the Mac's tmux close gives no reason and reads as before.
        // kosmos#10029: when the list could not be read, no close was tried, so it does not say "could not shut it down".
        because: (sops.unread ? `${didToJob} we could not check what is running on this computer, so it may still be going. `
          : `${didToJob} we could not shut it down, so it ${sops.unsure ? 'may still be' : 'is still'} going. ${closeWhy(sops)}`)
          + recordAndSay(false),
        steps,
      };
    }
  } else {
    steps.push({ label: 'closed its window', ok: true, note: 'it was not running' });
  }

  // Only now is it true that this agent is stopped and will stay stopped.
  /* #169: take back the trust line, but ONLY the one creation recorded as
     ours. No record means either the agent predates the record or the line
     was the person's own answer, and both resolve the same way: leave it,
     the inert direction. forgetFolder's own guards handle the gap since
     creation (a value the person changed no longer says yes and is left;
     already-gone answers ok). The step appears only when a record exists,
     so the common no-record removal stays exactly as quiet as before. */
  {
    let rec = null;
    try { rec = require('./trust').recordedWrite(clean); } catch { rec = null; }
    if (rec) {
      const gaveBack = step('took back the folder trust', () => {
        /* 🛑 THE MODULE'S OWN DRY-RUN GATE, and its first draft lacked it:
           a dry-run removal REALLY edited ~/.claude.json and REALLY burned
           the retry record while reporting nothing was touched. Same idiom
           as recordRemoval and restore's writer. */
        if (DRY_RUN && !runner) return true;
        let got = null;
        try { got = require('./trust').forgetFolder(rec.key, 'displaced' in rec ? rec.displaced : undefined, rec.madeEntry === true, rec.also); }
        catch { return false; }
        return Boolean(got && got.ok === true);
      });
      /* The record goes only when the take-back succeeded (or found nothing
         ours left); a failed one keeps the record so the next removal or a
         repair can retry, rather than stranding the line forever. Never in
         a dry run, which must leave both artifacts exactly as found. */
      if (gaveBack && !(DRY_RUN && !runner)) {
        try { require('./trust').dropRecord(clean); } catch { /* retried next time */ }
      }
    }
    /* kosmos#8322: the second key (an 8.3 or subst spelling) a launch wrote while the main key was already true, kept
       in its own record so this never reaches the main key. Same rules as above: only a recorded line, never in a dry
       run, the record dropped only once the take-back succeeded, and a step only when there is a record. */
    let alsoRec = null;
    try { alsoRec = require('./trust').recordedAlsoWrite(clean); } catch { alsoRec = null; }
    if (alsoRec) {
      const gaveBackAlso = step('took back the folder trust for its short path', () => {
        if (DRY_RUN && !runner) return true;
        let got = null;
        try { got = require('./trust').forgetAlso(alsoRec.also, alsoRec.config); }
        catch { return false; }
        return Boolean(got && got.ok === true);
      });
      if (gaveBackAlso && !(DRY_RUN && !runner)) {
        try { require('./trust').dropAlsoRecord(clean); } catch { /* retried next time */ }
      }
    }
  }

  /* 🛑 THE CODEX TRUST IS ITS OWN STEP, AND THAT IS THE POINT OF #1414, NOT A
     STYLE CHOICE. `trust.js` manages the CLAUDE side and mentions codex zero
     times, so the step above reported "took back the folder trust" TRUTHFULLY
     about a different file while this one accumulated forever. A true step
     read as a complete one. Two trusts, two steps, two sentences.
     ⚠️ Measured on the operator's own machine: entries were still present for
     directories that no longer existed.
     📌 Only for an agent that actually ran on codex. The home is whatever the
     plist recorded, or null, and null means the same default the WRITE used. */
  /* kosmos#8112 review 4: no Codex step at all for a variant spelling of another agent's recorded folder, so nothing
     reports a trust it did not take back. */
  if (codexJob && !(create.agentDirRecorded(clean) && !ownsFolder)) {
    /* 🛑 THE LABEL IS CHOSEN AFTER THE WORK, BECAUSE THIS CARD IS ABOUT A
       LABEL THAT OVERSTATED WHAT IT DID (PigeonPete, cross-review). `step()`
       records `{label, ok}` and nothing else, so a refusal would have shown
       as a bare failed step with its reason discarded, and the one refusal
       this can produce is not a failure at all: it means the person had
       EDITED that entry and we deliberately left it theirs.
       ⇒ Reporting that as "took back the codex folder trust: no" would be
       false in both halves. Two outcomes, two sentences, and the honest one
       is not even a failure. */
    let got = null;
    let threw = false;
    if (DRY_RUN && !runner) {
      got = { ok: true, removed: false, because: null };
    } else {
      try { got = create.forgetCodexFolder(create.workerDir(clean), codexHome, !codexHome); }
      catch { threw = true; }
    }
    const leftAlone = !threw && got && got.ok === false
      && typeof got.because === 'string' && got.because.includes('changed by hand');
    step(
      leftAlone
        ? 'left the codex folder trust alone, because it had been changed by hand'
        : 'took back the codex folder trust',
      () => (leftAlone ? true : Boolean(!threw && got && got.ok === true)),
    );
  }

  const recorded = step('took it off the board', () => recordRemoval(clean, job, true, shown));
  if (!recorded) {
    /**
     * ⚠️ THE LAST STATE WITH NO WAY BACK, and the sentence here was FALSE.
     *
     * It said the agent "will still appear on the board". It will not: the
     * board is built from live tmux panes, and the session was killed two steps
     * ago. So the agent is stopped, disabled, on no removed list and with no
     * card — invisible in every direction — and the one message about it
     * pointed at a board that would not show it.
     *
     * ⚠️ Not exotic, either. `readRemoved` fails OPEN by design, so a
     * `removed.json` that is corrupt rather than absent sends EVERY otherwise
     * successful removal down this branch.
     *
     * Every other partial hands back the launchd label through `recordAndSay`,
     * because when the record is what failed, the label is the only way back.
     * This branch was the one that did not, at the moment it mattered most.
     */
    return {
      outcome: OUTCOME.PARTIAL,
      because: `${shown} has been stopped, but we could not add it to the removed list, `
        + 'so it will not appear there to be put back, and its card has gone from the board. '
        + recoveryRoute(),
      steps,
    };
  }

  return {
    outcome: OUTCOME.REMOVED,
    /**
     * ⚠️ Only mentions the folder when there IS one. `exists()` deliberately
     * admits an agent on a startup job alone, so an agent with a plist and no
     * worker directory removes cleanly and was being reassured about a folder
     * it never had. Its three siblings (`hint`, `didToJob`, restore's two) were
     * each branched for the same reason; this one was missed.
     */
    // ⚠️ `existsExactly`, NOT `existsSync` -- this module's own note says
    // `existsSync` is not an answer to this question on a case-insensitive
    // volume, and `exists()` uses the exact form for the identical path. Left
    // as `existsSync` here, removing `CASEY` (exact plist, no CASEY folder,
    // a real `casey` folder) promises "its folder is still on your computer"
    // about a folder that agent never had. The hazard was fixed in two places
    // and this third one kept the old call.
    because: ownsFolder   // kosmos#8112 review 1/5: never another spelling's recorded folder
      ? `${shown} has been removed from Kosmos. Its folder and everything in it is still on your computer.`
      : `${shown} has been removed from Kosmos. Nothing on your computer was deleted.`,
    steps,
  };
}

/* ── putting it back ─────────────────────────────────────────────────────── */

function restoreInner(name, platform) {
  const clean = create.cleanName(name);
  const ops = jobOps(platform);
  /**
   * ⚠️ Same gate as `plan`, for symmetry rather than for a live hole. Restore's
   * launchctl arguments come from the stored RECORD, never from the request, so
   * a traversal name simply falls through to "is not on the removed list"
   * today. But `restore` does interpolate the name into the very paths
   * `unsafeToActOn` exists for, and the asymmetry is the kind that goes live
   * the day a record is written by a second route.
   */
  const unsafe = unsafeToActOn(clean);
  if (unsafe) return { outcome: OUTCOME.REFUSED, because: unsafe, steps: [] };
  /**
   * ⚠️ `readRemovedForWrite`, NOT `readRemoved`, and the difference is an
   * assertion of absence.
   *
   * `readRemoved` fails OPEN, so an unreadable-but-present list answers `[]` --
   * and restore would then say "`X` is not on the removed list" about a list
   * nobody could read. That is the defect class `plan` handles one function up
   * (`exists()` answers UNKNOWN and the refusal says "we could not check").
   * Not reachable from the screen today, because an unreadable list also draws
   * no Restore row to click; fixed for consistency rather than for a live bug,
   * since the next caller will not know that.
   */
  const stored = readRemovedForWrite();
  if (stored === UNREADABLE) {
    return {
      outcome: OUTCOME.REFUSED,
      because: `we could not read the removed list, so we cannot tell whether ${clean} is on it. Try again in a moment.`,
      steps: [],
    };
  }
  const record = stored.find((r) => r.name === clean);
  /**
   * ⚠️ SPOKEN NAME, same rule as `remove` and `plan`: act on `clean`, say
   * `shown`. Restore is reached from the removed list, which is the ONE screen
   * where a person may be looking at an agent they cannot currently see a card
   * for -- so a machine name here is even less recognisable than elsewhere.
   *
   * ⚠️ Falls back through the RECORD before the session name. A removed agent's
   * folder may have been renamed or emptied since, in which case `readIdentity`
   * has nothing to read and would answer with the session name; the label
   * captured at removal is what the person was actually shown at the time.
   */
  const shown = (record && record.shownAs)
    || status.readIdentity(clean).displayName
    || clean;
  if (!record) {
    return { outcome: OUTCOME.REFUSED, because: `${shown} is not on the removed list.`, steps: [] };
  }
  /* kosmos#9549 (review 2): a sandboxed board puts back nothing whose startup job it did not create, and says why,
     before the record leaves the removed list (a refused enable would otherwise still bring the card back, with a
     "may need starting by hand" that is not true). Not sandboxed: null, no read. */
  const sbx = ops.win32 && record.label ? win32job.sandboxRefusal(clean, record.worldId) : null;
  if (sbx) return { outcome: OUTCOME.REFUSED, because: `${sbx.because}. Nothing has changed.`, steps: [], refusedBy: 'sandbox' };

  /* #4896 review 3: a stopped removal frees its folder, so another name may have been connected to it since.
     Restoring now would put two agents on one folder: one instructions file, the same name and role on both, and two
     Claudes in one worker folder. Refused, naming who holds it. Review 4: this agent's own profile is read with the
     missing / unreadable split (store.readProfile answers {} for both): missing means nothing to check, unreadable
     refuses, and so does an unreadable profile list. */
  {
    let dirNow = null;
    let ownUnreadable = false;
    try {
      const own = JSON.parse(fs.readFileSync(path.join(store.PROFILES, store.profileFileName(clean)), 'utf8'));
      dirNow = own && typeof own.dir === 'string' && own.dir ? own.dir : null;
    } catch (err) { if (!(err && err.code === 'ENOENT')) ownUnreadable = true; }
    let taken;
    try {
      taken = ownUnreadable ? { ok: false } : dirNow ? require('./discover').folderTakenBy(dirNow, clean, { store }) : { ok: true, other: null };
    } catch { taken = { ok: false } /* review 7: a throw is "could not check", never an uncaught error */; }
    if (!taken.ok) {
      return { outcome: OUTCOME.REFUSED, because: `we could not check which agents use ${shown}'s folder, so we did not restore it. Try again in a moment.`, steps: [] };
    }
    if (taken.other) {
      /* Review 9: a second name that took a freed folder reads the SAME instructions file, so its display name is
         usually this agent's own ("Remove Carl first to restore Carl"). Then it is named by its own agent name. */
      const same = String(taken.other).trim().toLowerCase() === String(shown).trim().toLowerCase();
      taken = { ...taken, other: same && taken.name ? taken.name : taken.other };
      /* Review 4: when the holder is itself on the removed list (it may still be running there), "remove it first"
         would be a dead end: it is already removed. Say what is true instead. */
      return { outcome: OUTCOME.REFUSED, because: taken.removed
        ? `${shown}'s folder is also ${taken.other}'s, who was removed but may still be running there, and one folder holds one agent. Stop ${taken.other} first to restore ${shown}.`
        : `${shown}'s folder is now connected as ${taken.other}, and one folder holds one agent. Remove ${taken.other} first to restore ${shown}.`, steps: [] };
    }
  }

  /* #2609: the launch file points at the agent's ACCOUNT directory by absolute
     path (CLAUDE_CONFIG_DIR, or CODEX_HOME for a codex agent -- readJob folds
     both into `configDir`). If that account was deleted after the agent was
     removed -- which #2570 turned into a single guided click ("Delete for good
     and stop N agents?") -- restoring would re-enable a launchd job pointing at a
     directory that is gone: the "working agent that behaves like a blank one"
     state #1659 exists to prevent, and the removed list offered Restore anyway
     with nothing checking. Refuse when the account dir is gone, and say what
     makes it work -- re-add the account under the same name first. dirForLabel is
     deterministic, so a re-added account brings the exact path back, which is the
     disconnect-then-reconnect path #2570's own copy already points people at
     (after a disconnect the dir is renamed aside, not deleted, so re-adding
     restores it).
     ⚠️ SCOPE, so this refuses only the dishonest case:
      - A DEFAULT-account agent has `configDir: null` (no CLAUDE_CONFIG_DIR in its
        plist) and is untouched -- the default `~/.claude` always exists.
      - A GONE plist makes readJob return null, so this does not fire; that is the
        separate `plistGone` case reported below. This fires only when the plist
        EXISTS and names a configDir that does not.
      - win32 is covered too (#2614): restoreBlockedByMissingAccountDir reads a
        win32 agent's account dir back from its Scheduled Task (win32job.configDirFor,
        a projection of the same remembered task definition create.readJob's win32
        arm reads), so the one check runs on both platforms.
      - It fires regardless of `record.label` (whether launchd would re-enable a job).
        That is intended: a label-less agent restores by "put the card back, start it
        the way you did before", and a manual start points at the same gone dir -- so
        refusing with "re-add the account first" is right for both, not just the
        re-enable case.
     `fs.existsSync` matches the sibling `startableGone` plist check; its macOS
     case-insensitivity errs SAFE here -- a case-variant dir reads as present, so
     we do not over-refuse a restore that would in fact land somewhere real. Two
     more existsSync/read edges, enumerated rather than guarded because both are
     unreachable under the account lifecycle and the sibling checks in this file do
     not guard them either:
      - on a Mac, `create.readJob(clean, undefined, platform)` reads `plistPath(clean)` with a plain readFileSync,
        which is case-insensitive too -- so a HAND-DELETED plist for `clean` plus a
        live case-variant same-stem agent (`CASEY` vs `casey`, the exact shape this
        file's `existsExactly` history records) could read the OTHER agent's job and
        judge configDir off a stranger. Needs plistGone AND that collision; the
        sibling startableGone read carries the same weakness, so this check is no
        stricter than its neighbours by design.
      - `existsSync` calls a path that is now a FILE (not a dir) "present", so an
        account dir replaced by a stray same-named file would pass here and fail
        later. `dirForLabel`/`prepare` always mkdir the directory and removal always
        operates on the whole dir, so the lifecycle never produces this.
     The platform split lives inside restoreBlockedByMissingAccountDir (the file's
     own `(platform || process.platform) === 'win32'` idiom, as in jobFor). */
  const goneDir = restoreBlockedByMissingAccountDir(clean, platform);
  if (goneDir) {
    return {
      outcome: OUTCOME.REFUSED,
      because: `${shown} ran on an account whose folder is gone (${goneDir}), so restoring it now would start it pointing at a directory that no longer exists. Add that account back under the same name first, then restore.`,
      steps: [],
    };
  }

  const steps = [];
  function step(label, fn) {
    try {
      const r = fn();
      steps.push({ label, ok: r !== false });
      return r !== false;
    } catch {
      steps.push({ label, ok: false });
      return false;
    }
  }

  let started = true;
  // ⚠️ Whether the startup FILE is still there, captured before the step runs.
  // The step returns true when it is gone (the enable stands, so their own
  // tooling can start it) -- which is right, but it left the terminal message
  // claiming the agent was "set to start again" when launchd has nothing to
  // load and will not start it at the next login either. The comment inside the
  // step says a missing plist "fails in a way worth reporting rather than
  // hiding"; nothing reported it.
  /* 🛑 "IS THERE STILL SOMETHING THAT WOULD START IT", asked per platform. The
     Mac stats the plist; on win32 there is no file and `record.plist` is null, so
     the old expression answered TRUE for every Windows restore and produced the
     sentence "the file that starts it is no longer on this computer" about an
     agent whose task was registered and fine. `startableGone` asks the real
     question on each substrate (see jobOps). */
  const plistGone = Boolean(record.label) && ops.startableGone(clean, record);
  if (record.label) {
    started = step('let it start again', () => {
      if (!ops.enable(clean, record)) return false;
      return ops.startNow(clean, record);
    });
  }

  // ⚠️ Taken off the list even when the start failed. The record's purpose is
  // "Kosmos is hiding this"; leaving it there would hide an agent that is back,
  // and the PARTIAL below says plainly that it may need starting by hand.
  const forgotten = step('put it back on the board', () => {
    if (DRY_RUN && !runner) return true;
    // ⚠️ Same hazard as `recordRemoval`: rewriting the list from a read that
    // failed would drop every other removed agent's record while claiming to
    // have restored this one.
    const existing = readRemovedForWrite();
    if (existing === UNREADABLE) return false;
    writeRemoved(existing.filter((r) => r.name !== clean));
    return !isRemoved(clean);
  });

  if (!forgotten) {
    /**
     * ⚠️ BOTH HALVES CAN FAIL, and this branch used to speak for only one.
     *
     * It opened with "we started `<name>` again" unconditionally -- so when the
     * enable ALSO failed, the person was told the agent had been started by
     * code that had just watched that fail, and the "may need starting by hand"
     * sentence never rendered because this return came first. Two independent
     * outcomes, reported as two.
     */
    return {
      outcome: OUTCOME.PARTIAL,
      because: started
        ? `we started ${shown} again, but could not take it off the removed list, so it may still be hidden.`
        : `we could not start ${shown} again, and could not take it off the removed list either, `
          + 'so it stays hidden and stopped. Trying again is safe.',
      steps,
    };
  }
  if (!started) {
    /* kosmos#8475: a Windows agent whose startup job was removed on its own (delete-leftover's taskOnly delete, for a
       task left with no folder) has no task to turn back on, so "starting by hand" is the wrong way back: Start at login
       sets the task up again once the board offers it (register.survey's missing list). Only on a look that answered
       "not registered"; a look that failed keeps the general sentence. */
    let taskGone = false;
    if (ops.win32) {
      try { const pr = win32job.presence(clean, record.worldId); taskGone = pr.known === true && pr.registered === false; } catch { taskGone = false; }
    }
    if (taskGone) {
      /* The account and model clause is delete-leftover's, so the two sentences about this way back cannot disagree.
         kosmos#8478: it says the agent starts on the account and model it was set to when its profile recorded them
         and they can still be put back, and the main account and the model it last ran where not. */
      let folderThere = false;
      try { folderThere = fs.statSync(create.workerDir(clean)).isDirectory(); } catch { folderThere = false; }
      let starts = '.';
      try { starts = require('./delete-leftover').startsAgainWords(clean); } catch { starts = '.'; }
      return {
        outcome: OUTCOME.PARTIAL,
        /* review 2: the offer needs the folder (register.survey's missing list), so with it still missing the sentence
           says to put it back first rather than promise an offer that never comes. */
        because: `${shown} is back on the board, but its startup job is no longer set up, so it will not start on its own. `
          + `${folderThere ? 'Use' : 'Once its folder is back, use'} Start at login when Kosmos offers it${starts}`,
        steps,
      };
    }
    return {
      outcome: OUTCOME.PARTIAL,
      /* #4918 review 33: on Linux a missing unit file fails the enable first, so the Mac's plistGone sentence below
         was never reached and the person was told to start by hand something that no longer exists. */
      because: ops.linux && plistGone
        ? `${shown} is back on the board, but the file that starts it is no longer on this computer, so it will not start on its own. Whatever set this agent up originally is what can put that back.`
        : `${shown} is back on the board, but we could not start it again. It may need starting by hand.`,
      steps,
    };
  }

  /**
   * ⚠️ SAYS WHAT WAS CHECKED, WHICH IS THAT THE JOB IS LOADED AND ENABLED.
   *
   * `bootstrap` succeeding means launchd accepted the job, NOT that the agent
   * is running — a plist with `RunAtLoad` off, or one whose program dies
   * immediately, both load fine. "It is back" asserted the second from evidence
   * for the first, and restore is the worst place in this module for a claim
   * nobody verified: it is what makes the removal's single light question an
   * honest one. The board is the thing that will actually show it running,
   * within one poll, and it derives that from tmux rather than from us.
   */
  return {
    outcome: OUTCOME.RESTORED,
    // ⚠️ Two sentences, because two things can be true. An agent removed while
    // it had no startup job has nothing to re-enable, and telling somebody it
    // is "set to start again" would be a claim about a job that does not exist.
    because: (() => {
      if (!record.label) {
        /* #2651: A CARD CLEARED BY THE UNTIED OVERRIDE WAS NEVER STOPPED. Its
           session kept running the whole time, so restoring it needs no "start
           it again" -- un-hiding is enough and the board repaints it on its own
           within a poll. The generic no-label message below is for an agent that
           had no startup job AND was actually stopped, where starting it again
           IS what brings it back. */
        if (record.leftRunningByChoice) {
          return `${shown} is no longer removed from Kosmos. Its terminal session was left running when you cleared the card, so it will reappear on the board on its own within a few seconds.`;
        }
        // ⚠️ Not "is back on the board" -- there is no card until something
        // starts it, and Kosmos has no job to start. Says what it did do.
        return `${shown} is no longer removed from Kosmos. It was not set to start on its own, so there was nothing `
          + 'to turn back on: it will reappear once you start it again the way you did before.';
      }
      if (plistGone) {
        return `${shown} is back on the board, and we have turned its startup entry back on. `
          + 'But the file that starts it is no longer on this computer, so it will not start on its own. '
          + 'Whatever set this agent up originally is what can put that back.';
      }
      return `${shown} is back on the board and set to start again.`;
    })(),
    steps,
  };
}

/**
 * ⚠️ Wrapped at the boundary, not at each return. `remove` has five outcomes
 * and `restore` four, and the PARTIALS need the marker as much as the successes
 * do: in env dry-run the post-kill look-again answers "still there" (every
 * command reports success, including `has-session`), so a dry run actually
 * lands on a partial whose text describes work that did not happen.
 */
/* #6173 review: refused while an account move holds the agent, as a sync restart is. A removal between the move's
   bootout and bootstrap would have its disabled job asked to load again; refusing is one sentence, measured or not. */
function remove(name, opts) {
  const busy = busyRefusal(name) || deletingRefusal(name, 'what is left of this agent is being deleted now, so there is nothing to remove');
  if (busy) return busy;
  return markDryRun(removeInner(name, opts));
}
/* kosmos#7835: a delete of what is left under this name may be waiting on the Windows Recycle Bin with the board free.
   Starting, restarting, removing or putting back that agent meanwhile would let the delete's last steps (its tokens,
   records, history) land on a live agent, so each refuses. Not in busyRefusal: delete-leftover asks that one itself. */
function deletingRefusal(name, because) {
  let deletingNow = false;
  try { deletingNow = require('./delete-leftover').deletingName(name); } catch { deletingNow = false; }
  return deletingNow ? { outcome: OUTCOME.REFUSED, steps: [], because } : null;
}
function restore(name, opts) {
  const deleting = deletingRefusal(name, 'what is left of this agent is still being deleted, so it was not put back');
  if (deleting) return deleting;
  /* kosmos#6239 (round 2): putting a removed agent back starts it, so a restore the person asked for (`quiet: true`)
     is refused in the policy's quiet hours, as Start is (restart above). */
  if (opts && opts.quiet === true) {
    let q = { ok: true };
    try { const op = require('./orgpolicy'); op.inForce(); q = op.quietAllows(); /* a fresh bundle first, then the strict read */ } catch { q = { ok: true }; }
    if (q.ok !== true) {
      try { require('./agentevents').recordRefusal({ agent: create.cleanName(name), rule: 'quiet-hours' }); } catch { /* not reported */ }
      return { outcome: OUTCOME.REFUSED, steps: [], because: `it was not put back: ${q.because}`, quiet: true };
    }
    /* kosmos#6309: and not at the policy's monthly usage cap, as for quiet hours. A fault reads as open. Not reported as an
       agent event: the coordinator has no rule word for the cap. */
    let c = { ok: true };
    try { c = require('./usagecap').capAllows(); } catch { c = { ok: true }; }
    if (c.ok !== true) return { outcome: OUTCOME.REFUSED, steps: [], because: `it was not put back: ${c.because}`, capped: true };
  }
  return markDryRun(restoreInner(name, opts && opts.platform));
}

/* #7470: the restart's own "nothing changed" sentence, one spelling, so a caller that saved something before
   restarting (a provider or model switch) can leave it out: there, something WAS changed. */
const RESTART_CHANGED_NOTHING = 'Nothing was changed.';
/* kosmos#10029: said in place of RESTART_CHANGED_NOTHING when the close may have landed. It promises nothing about what
   happens next, on purpose: a claude agent's supervisor resumes the same session with the command line it started with,
   and a codex agent's recorded pid IS its supervisor, which nothing restarts until the next logon or board start
   (win32live.js, win32supervisor.js). Restart starts a stopped agent too, so pressing it again is right in every case. */
const RESTART_MAY_HAVE_CLOSED = 'It may have closed anyway, so restart it again in a moment to be sure it is running.';
/* #7470 + kosmos#10029: a restart's reason, said after something WAS saved (a switch, an account move, an answer). The
   restart's own "Nothing was changed." is false there, so it is left out; so is RESTART_MAY_HAVE_CLOSED, since those
   answers give their own next step, unless `opts.keepNextStep` (a caller with none of its own). A reason with no full
   stop (a thrown error's message) still ends its sentence; "(code 5)" too. Under dry-run the restart adds its own
   "(Nothing actually happened ...)" after the constant, which is left whole: true there. Used by server.js
   (switchRestartWhy) and engine/accountmove.js, so the two cannot drift. */
function restartWhyAfterSave(back, opts) {
  const why = String((back && back.because) || '').trim();
  /* kosmos#10032 review 1: a sandboxed board's refusal ends "Nothing has changed." (its own spelling, pinned elsewhere),
     equally false once something was saved. */
  const nothing = [RESTART_CHANGED_NOTHING, 'Nothing has changed.'];
  const tails = opts && opts.keepNextStep ? nothing : nothing.concat([RESTART_MAY_HAVE_CLOSED]);
  const tail = tails.find((t) => why.endsWith(t));
  const kept = tail ? why.slice(0, -tail.length).trim() : why;
  return kept && !/[.!?]\)?$/.test(kept) ? kept + '.' : kept;
}
/**
 * Start an agent's session over, so it reads its instructions again.
 *
 * 🔑 WHY IT LIVES IN THIS FILE. Everything a restart needs is here already and
 * is here for reasons that were paid for: the verified session kill (a kill's
 * own exit code is not evidence the session has gone), the `=` -anchored target
 * that stops a prefix match reaching a longer-named stranger, `jobFor`'s
 * ours-versus-theirs check, and `unsafeToActOn`. A restart module beside this
 * one would be a second derivation of tmux and launchd semantics, which is the
 * habit this codebase has paid for more than any other.
 *
 * 🛑 IT KILLS THE SESSION AND LETS LAUNCHD DO THE REST, and that is the whole
 * mechanism. `plistFor` sets `KeepAlive` true with a thirty-second
 * `ThrottleInterval`, and the supervisor ADOPTS an existing session rather than
 * replacing it. So bouncing the launchd job alone would restart the supervisor,
 * which would find the old session, adopt it, and change nothing — a Restart
 * button that reports success and restarts nothing. The session has to go first.
 *
 * ⚠️ AND IT DOES NOT WAIT AROUND TO SAY IT WORKED. The new session appears when
 * launchd re-runs the supervisor, up to `ThrottleInterval` later. Blocking on
 * that would hold a request open for half a minute; claiming it had already
 * happened would be a lie of the exact kind this file refuses. The verdict says
 * the session was ended and that it comes back on its own, which is what is
 * true at the moment we answer.
 *
 * 📌 REFUSES ON A SESSION WE CANNOT TIE TO THIS AGENT, same rule as removal. A
 * pane merely borrowing the name is somebody else's work, and killing it would
 * be the most destructive thing this product can do to a bystander.
 */
function* restartSteps(name, cause, platform, startIfDead) {
  const clean = create.cleanName(name);
  const unsafe = unsafeToActOn(clean);
  if (unsafe) return { outcome: OUTCOME.REFUSED, because: unsafe, steps: [] };

  /* kosmos#9403 review 4: the task's definition read off the board's thread first. An account move has just re-registered
     the task (forgetting it), and the readers below (readIdentity, and the community line's instructions read, through
     create.recordedRunner) would each find it gone and ask schtasks synchronously. The sync driver reads as before. */
  if ((platform || process.platform) === 'win32') {
    yield { call: { sync: () => null, async: () => win32job.cachedTaskSpecAsync(clean).catch(() => null) } };
  }
  const shown = status.readIdentity(clean).displayName || clean;
  const ops = jobOps(platform);
  /* kosmos#9403: on Windows the lookup is a schtasks /Query: yielded as a call, so the async driver does not hold the
     board's thread on it. The sync driver calls jobFor as before. */
  const job = ops.win32
    ? yield { call: { sync: () => jobFor(clean, platform), async: () => jobForWin32Async(clean) } }
    : jobFor(clean, platform);
  if (!job) {
    return {
      outcome: OUTCOME.REFUSED,
      steps: [],
      because: `${shown} was not started by Kosmos, so we cannot start it again. `
        + 'Whatever launched it is what can restart it.',
      cannotStart: true,   // #7470: a start or restart from its card cannot help (callers word their next step by it)
      noJob: true,         // kosmos#8724: the reason is the missing job, so a window linked by hand can be offered one
    };
  }
  /* kosmos#9549: a sandboxed board restarts nothing it did not create, and says why, before anything is ended. */
  const sbx = ops.win32 ? win32job.sandboxRefusal(clean, job.worldId) : null;
  if (sbx) return { outcome: OUTCOME.REFUSED, steps: [], because: `${sbx.because}. Nothing has changed.`, refusedBy: 'sandbox' };

  const found = yield* sessionForSteps(clean);
  /* #3410: a FULLY-DEAD agent (no live session) is no longer REFUSED -- it is STARTED. This is
     the state Josh's never-connected agents and Nora are in (server.js builds them
     state:'stopped', session:null = FOUND.NONE), and it is the primary population the "Start this
     agent" button targets. `jobFor` above already proved the launch job exists (its plist is on
     disk), so there is a job to bootstrap; there is simply no session to close first. Before this,
     restartInner refused with "it starts itself when this computer is on" -- but that copy's
     promise has NO mechanism behind it for an agent whose launchd job is not loaded, which is
     exactly Nora (launchctl list showed nothing). Bootstrapping the job IS that missing mechanism
     (Alexandra's manual `launchctl bootstrap gui/<uid> .../com.kosmos.agent.<name>.plist`, in
     code). `fromDead` carries this through the SAME disruption + relaunch + loaded-verify path
     below, skipping only the kill (there is nothing to close). FOUND.UNTIED / UNKNOWN still refuse
     -- a session we cannot tie to this agent is a bystander's, and touching it is the worst thing
     this product can do.
     🛑 SCOPED to callers that OPT IN via `startIfDead` (the /restart and /trust-and-restart
     buttons -- explicit start/restart affordances). A caller that did NOT opt in (the
     model/provider/account config-SWITCH routes) keeps the prior behavior: it saves the config
     but does not START a dead agent as a side effect, and its own "starting again" copy is never
     shown to a never-run agent. Whether a config switch should also start a dead agent is a
     separate, deliberate decision, not an incidental effect of this change. */
  const fromDead = found.kind === FOUND.NONE;
  if (fromDead && !startIfDead) {
    return {
      outcome: OUTCOME.REFUSED,
      steps: [],
      /* The launch model in create's words (#671): one spelling of the self-starting fact. */
      because: `${shown} is not running, so there is nothing to restart. `
        + create.selfStartsSentence(platform),
    };
  }
  if (!fromDead && found.kind !== FOUND.OURS) {
    return {
      outcome: OUTCOME.REFUSED,
      steps: [],
      because: `something is running under ${shown}'s name and we cannot confirm it is this agent, `
        + 'so we have left it alone.',
      cannotStart: true,   // #7470: the card's Start and Restart meet this same refusal
    };
  }

  /* #2019: we are committed to acting on a real fleet agent, so record the
     deliberate disruption BEFORE we take the pane down. Written here, ahead of
     the kill, so there is no instant where the pane is dead but the board has
     no record of why -- which is the exact "this agent doesn't exist" flash
     this removes. If the kill then fails (PARTIAL, the agent is still running),
     the record is cleared below so a still-live agent is never marked
     restarting. Best-effort: a bookkeeping write must never sink a restart, so
     `begin` never throws and its result is not gated on. The cause (restart /
     model / provider / account / instructions) rides through from the route.
     ⚠️ DRY_RUN-gated the way recordRemoval and the trust writer are: a pure
     dry-run (no injected runner) must not touch the disruption store. It was
     incidentally clean already -- a pure dry-run fails the `ended` check below
     and reaches disruption.clear -- but an explicit gate matches the module's
     convention rather than relying on that coupling (challenge iter 1). */
  /* #4006: a failed restart already on file stays failed if this attempt (typically the person's own Restart of a
     no-pane agent, a fromDead start) fails too; only a success, removal or creation ends it. */
  let wasFailed = false;
  try { wasFailed = disruption.read(clean).failed === true; } catch { wasFailed = false; }
  if (!(DRY_RUN && !runner)) disruption.begin(clean, cause);

  const steps = [];
  /* #6173: a step is a generator (its commands yielded), so `yield* step(...)`. An act a platform does not provide
     as a step (a removal-path disable, or win32's absent diagnose) runs as before inside `now`, synchronously under
     either driver. */
  const step = function* (label, gen) {
    try {
      const r = yield* gen;
      steps.push({ label, ok: r !== false });
      return r !== false;
    } catch {
      steps.push({ label, ok: false });
      return false;
    }
  };
  const now = function* (fn) { return fn(); };   // yields nothing: the act runs as it always has
  const act = (k, ...a) => (ops.steps && ops.steps[k] ? ops.steps[k](...a) : now(() => ops[k](...a)));
  let boot = null;   // this restart's own last bootstrap answer (#6173: lastBootstrap is shared between restarts)

  const session = found.session;   // null when fromDead: there is no session to close
  /* #4289: the Kosmos community block is added or removed HERE, at a restart, with the Community switch
     read now. Before the old session is closed, not after: the supervisor answers the close by starting
     a fresh session, and a write after it could race that and leave the new session reading the old
     file. The board start also writes it (kosmos#5297, communityblock.refreshEveryone); this is the only place it is
     removed for an existing agent. Never gates the restart; only a failure is reported. */
  try {
    // kosmos#8156: a test seat is written as not taking part (tellAgent), so the failure label says so too.
    const participating = require('./communityswitch').participating() && !require('./communityswitch').isTestSeat(clean);
    const told = require('./communityblock').tellAgent(clean, participating);
    if (told.state !== require('./projects').TOLD.TOLD) steps.push({ label: `could not ${participating ? 'add' : require('./communityblock').policyStopped() ? 'write the line saying it does not take part in' : 'remove'} the Kosmos+ community section (${told.because})`, ok: false });   // kosmos#6239
  } catch { /* never stops a restart */ }
  /* The kill and its look-again live in `sessionOps` -- one dispatch shared with
     `removeInner`, which is what gives this path a win32 arm. Restart is the
     caller that NEEDS the session ended without the job being disabled: the
     supervisor answers the death by starting a fresh session, which is the whole
     mechanism the comment above describes.
     #3410: a fully-dead agent has no session, so there is nothing to close -- skip straight to
     the relaunch (which bootstraps the launchd job). `ended` is vacuously true there; the kill
     runs only for a live (FOUND.OURS) agent. */
  const sops = sessionOps(platform);
  const ended = fromDead ? true
    : yield* step('closed its window', sops.endSteps ? sops.endSteps(session) : now(() => sops.end(session)));

  if (!ended) {
    /* #2019: the kill failed, so the agent is still running the older
       instructions -- nothing was disrupted. Clear the record we set above so
       this still-live agent does not read as RESTARTING if it later stops for a
       real reason. */
    /* kosmos#10029 (review 8): cleared even when the close may have landed. Keeping it was tried and reverted: once its
       window lapses, status.js carries it on as "not back yet" until a live reading, so a codex agent whose supervisor
       the close took (nothing restarts it) would read as restarting indefinitely. */
    disruption.clear(clean);
    return {
      outcome: OUTCOME.PARTIAL,
      steps,
      because: (sops.unread ? `we could not check what is running on this computer, so ${shown} may still be running the older instructions. `
        : `we could not close ${shown}'s window, so it ${sops.unsure ? 'may still be' : 'is still'} running the older instructions. ${closeWhy(sops)}`)   // kosmos#7451
        /* kosmos#10029: when the close may have landed, "Nothing was changed" could be false: the agent may be stopped
           (and not restarted, for a codex agent) or resumed on its old command line. switchRestartWhy drops it for a
           switch, which gives its own next step, and keeps it for the plain restart route. */
        + (sops.mayHaveClosed ? RESTART_MAY_HAVE_CLOSED : RESTART_CHANGED_NOTHING),
    };
  }

  /**
   * 🛑 THE RELAUNCH IS THE MECHANISM, NOT A NUDGE -- AND THIS IS WHERE NORA VANISHED (#3418).
   * `stopNow` is `bootout`, which UNLOADS the job from launchd. After it, there is no loaded
   * job for `KeepAlive` to revive, so `startNow`'s `bootstrap` is REQUIRED, not a "do it now
   * rather than in thirty seconds" nudge. An earlier version of this comment claimed KeepAlive
   * brings the agent back on its own and that a failed start was therefore not a failed
   * restart -- true for a job that STAYS loaded (a kickstart), FALSE for the bootout+bootstrap
   * pair here. Its cost: a bootstrap that did not truly reload the job left Nora unloaded,
   * `RESTARTED` was returned anyway, the class-1 auto-handler logged a false "handled", and she
   * disappeared -- no error, no card, no `needs_you`. So the verdict below is CONDITIONED on
   * the relaunch actually taking.
   *
   * 🛑 BOOTOUT THEN BOOTSTRAP, NOT KICKSTART, AND THE DIFFERENCE IS WHETHER A
   * CHANGED PLIST TAKES EFFECT. launchd holds a job's ProgramArguments from the
   * moment it was bootstrapped; asking a loaded job to run again re-runs it with
   * the arguments launchd already has. `create.setModel` rewrites that file and
   * then calls this, so a kickstart would edit the file and start the OLD
   * model — the same shape as letting the supervisor adopt the old window.
   *
   * ⚠️ `bootout` answers 3 for a job that is not loaded, which is this file's
   * own documented case and is success for us: the point is that it is not
   * running with stale arguments when we bootstrap.
   */
  /* The win32 pair is `/End` then `/Run`, and it preserves the property the
     comment above turns on: a task re-reads its command line when it is run, so
     a re-registered job (a model change, an account flip) takes effect rather
     than starting again with the arguments the old instance was holding. */
  /* #3431: capture the liveness baseline BEFORE the /End+/Run relaunch, platform-neutrally.
     On win32 this is the supervisor's pre-restart identity, so the loaded check below can tell
     the NEW supervisor from a state file the dying one left behind; on the Mac there is no
     `beforeRestart` op and this is null, which the Mac's `loaded` ignores. */
  const before = ops.beforeRestart ? ops.beforeRestart(clean, job) : null;
  lastBootstrap = null;   // #4006: this relaunch's answer only, never an earlier agent's
  /* #4964: only bootstrap once launchd has really let go of the old job (the Mac; Windows' /End+/Run has no such
     gap). If it is still held when the wait runs out, bootstrap anyway, but an "already loaded" answer then means the
     dying job, and print answers for it too, so neither is trusted: not loaded, and the #4006 second try runs. */
  /* A bootout that failed may have stopped nothing, so its job is taken as still held and is not waited on (a refused
     one would never leave). A 5 from the bootstrap is then the old job. Not measured: a bootout that timed out after
     launchd began the teardown; that job does leave, and with no wait the restart ends PARTIAL (honest, not
     recovered). Accepted. */
  let held = false;
  let firstLoadedNew = false;
  let stopped = false;
  const relaunched = yield* step('asked it to start again now', (function* () {
    stopped = yield* act('stopNow', clean, job);
    if (ops.waitUnloaded) held = stopped ? !(yield { unload: job.label }) : true;
    /* #4918 review 8: on Linux a refused stop leaves the old service running, and the start that follows is a no-op
       on an active unit, so is-active would answer for the OLD one. Held, as the Mac's refused bootout is. */
    if (ops.linux) held = !stopped;
    const started = yield* act('startNow', clean, job);
    boot = lastBootstrap;
    firstLoadedNew = bootstrapLoadedNew(boot);
    return started;
  })());
  /* Held: only a bootstrap that really answered 0 is a new job. "Already loaded" is the dying job, and no bootstrap at
     all (a launch file that is gone: startNow returns true without one) leaves print answering for the dying job. */
  const heldAnswer = () => !ops.win32 && held && (ops.linux || !bootstrapLoadedNew(boot));
  const confirmLoaded = function* () { if (heldAnswer()) return false; return yield* act('loaded', clean, job, before); };
  /* #3418: bootstrap can return 0 without the job actually loading, so CONFIRM it is loaded
     rather than trusting the OS call -- this is the exact check that would have caught Nora
     (job registered on disk, not loaded). Routed through step() and short-circuited on a dead
     relaunch: a SKIPPED confirmation is then never recorded as a FAILED one (the steps array is
     rendered to the person verbatim, so a plain bootstrap failure must not read as two separate
     failures), and the check gets the same try/catch every other op in this function has. The
     verdict gates on `loaded` directly, not on `steps`. */
  let loaded = relaunched && (yield* step('confirmed its job is loaded', confirmLoaded()));
  /* #4006: one more try before giving up, after launchd has had a moment to finish the unload.
     Josh's Grok agent (2026-09-26) was the second #3418-class case: a restart whose job did not
     reload, while a bootstrap by hand minutes later worked at once. Only when the file is still
     there (a missing one cannot be bootstrapped at all). */
  if (!loaded && !ops.win32 && !ops.startableGone(clean, job)) {   // the Mac's bootout/bootstrap race; on Linux a second start is harmless
    yield { retry: true };
    const again = yield* step('asked it to start once more', (function* () {
      /* #4964: and again before the second bootstrap, unless the first one loaded a new job: then launchd holds OURS
         (a print that failed once sent us here), and waiting would only time out on it and call it the dying one. */
      if (ops.waitUnloaded) held = firstLoadedNew ? false : stopped ? !(yield { unload: job.label }) : true;
      const started = yield* act('startNow', clean, job);
      boot = lastBootstrap;
      return started;
    })());
    loaded = again && (yield* step('confirmed its job is loaded on the second try', confirmLoaded()));
  }

  if (!loaded) {
    /* The relaunch did not take: bootout already unloaded the job, so nothing will bring the
       agent back on its own. Report PARTIAL -- the agent is not running. This is what stops the
       class-1 auto-handler logging a false "handled" and the Restart button telling a person an
       agent is back when it is not. #4006: and on the Mac, mark the record FAILED rather than
       clearing it, so the card says the restart did not come back (needs_you) until the agent is
       running again, instead of a quiet "not running"; and keep what launchd said. */
    let diagnostics = null;
    try {
      diagnostics = ops.steps && ops.steps.diagnose ? yield* ops.steps.diagnose(clean, job, boot)
        : ops.diagnose ? ops.diagnose(clean, job) : null;
    } catch { diagnostics = null; }
    /* The Mac only: a Windows row has no pane-side clear for a failed record (status reads it paneless), so it
       keeps today's clear there. */
    /* A START of a never-run or fully-dead agent is not a restart that did not come back: the route says what
       happened, and the card keeps its ordinary "not running". */
    /* And a launch file that is gone: restarting cannot help, so "restart it" would be wrong; the route says it has
       to be created again. */
    // kosmos#9403: on Windows startableGone is the same schtasks /Query, yielded as a call for the same reason.
    const cannotRestart = ops.win32
      ? yield { call: { sync: () => ops.startableGone(clean, job), async: async () => (await win32job.statusAsync(clean, job && job.worldId)).registered !== true } }
      : ops.startableGone(clean, job);
    if (!(DRY_RUN && !runner)) {
      if (ops.win32 || cannotRestart || (fromDead && !wasFailed)) disruption.clear(clean);
      else disruption.fail(clean, diagnostics);
    }
    /* A missing launch file cannot be bootstrapped at all (startNow returns true without ever
       trying), so "try again" is not actionable in that sub-case -- say what actually has to
       happen instead of sending the person into an indefinite retry that keeps no-opping. */
    const gone = cannotRestart;
    /* #3410: the messages differ for a fully-dead start -- there was no window to close, so
       "we closed X's window but..." would be false. Say what actually happened in each case. */
    return {
      outcome: OUTCOME.PARTIAL,
      steps,
      ...(gone ? { cannotStart: true } : {}),   // #7470: it has to be created again; a start cannot help
      because: gone
        ? (fromDead
            ? `${shown}'s launch file is gone, so we could not start it. It has to be created again.`
            : `we closed ${shown}'s window but its launch file is gone, so we could not start it `
              + 'again. It has to be created again.')
        /* #3431: win32-accurate wording. On Windows the relaunch is a task /Run, and what fails
           is the supervisor coming up, not a launchd job "loading" -- so say what actually
           happened rather than borrowing the Mac's launchd language. */
        : (ops.win32
            ? (fromDead
                ? `we started ${shown}'s task but its supervisor never came up, so it is not `
                  + 'running. It needs another try.'
                : `we closed ${shown}'s window and started its task, but its supervisor never came `
                  + 'up, so it is not running right now. It needs another restart.')
            /* #4918 review 3: on Linux the job is a systemd user service; say so, never macOS's launch job. */
            : ops.linux
              ? (!stopped && !fromDead
                ? `we closed ${shown}'s window but systemd would not stop its service, so the restart did not take `
                  + 'effect. If it is running, it is still running as before; if not, it needs another restart.'
                : fromDead
                  ? `we could not start ${shown}. systemd did not start its service, so it is not running. `
                    + 'It needs another try.'
                  : `we closed ${shown}'s window but could not start it again. systemd did not start its service, `
                    + 'so it is not running right now. It needs another restart.')
            /* #4964: launchd refused the bootout, so the old job was never asked to stop: it may still be running
               as before, and whatever this restart was for (a switched provider) did not take effect. */
            : !stopped && !fromDead
              ? `we closed ${shown}'s window but macOS would not stop its launch job, so the restart did not take `
                + 'effect. If it is running, it is still running as before; if not, it needs another restart.'
            : (fromDead
                ? `we could not start ${shown}. Its launch job did not load, so it is not running. `
                  + 'It needs another try.'
                : `we closed ${shown}'s window but could not start it again. Its launch job did not `
                  + 'reload, so it is not running right now. It needs another restart.')),
    };
  }

  return {
    outcome: OUTCOME.RESTARTED,
    steps,
    /* #3410: no "again" for a fully-dead agent that may never have run. Both say the window
       comes up on its own, which is the supervisor answering the now-loaded job. */
    because: fromDead
      ? `${shown} is starting. It reads its instructions when it starts, `
        + 'so it will have the current ones. Its window comes up on its own.'
      : `${shown} is starting again. It reads its instructions when it starts, `
        + 'so it will have the current ones. Its window comes back on its own.',
  };
}

/* #6173: the agents an async restart is working on right now. A sync restart (or a removal) of one of them is refused
   rather than run alongside it: two bootout/bootstrap pairs interleaved on one job is the #3418 class (an agent left
   unloaded). */
const RESTARTING = new Set();
/* Whether any async restart still has a command in flight: what a board restart must wait for (server.js). */
function restartingNow() { return RESTARTING.size > 0; }
/* #6173 review 1: and the agents a move has not reached yet. A sync restart of one of those ran, and the move then
   restarted it again a minute later; so a move holds every agent it will restart until it has done that one. */
const HELD = new Set();
function holdForMove(names) { for (const n of names) HELD.add(create.cleanName(n)); }
function releaseFromMove(name) { HELD.delete(create.cleanName(name)); }
/* Whether a move holds the agent or is restarting it now: what the class-1 sweep asks before it restarts one. */
function heldByMove(name) { const clean = create.cleanName(name); return HELD.has(clean) || RESTARTING.has(clean); }
function busyRefusal(name, { held = true } = {}) {
  const clean = create.cleanName(name);
  if (!RESTARTING.has(clean) && !(held && HELD.has(clean))) return null;
  const shown = (() => { try { return status.readIdentity(clean).displayName || clean; } catch { return clean; } })();
  return {
    outcome: OUTCOME.REFUSED,
    steps: [],
    because: `${shown} is part of an account move that has not finished with it yet, so we left it alone. Try again when that has finished.`,
  };
}

function restart(name, cause, opts) {
  const busy = busyRefusal(name) || deletingRefusal(name, 'what is left of this agent is being deleted now, so it was not started');
  if (busy) return busy;
  /* kosmos#6239: a start or restart the PERSON asked for (`quiet: true`, the Start and Restart routes) is refused in the
     policy's quiet hours, and reported to whoever set it. Restarts the board makes itself (a provider or model change,
     an account move) are not: they finish a change already made. A policy read that throws does not refuse. */
  if (opts && opts.quiet === true) {
    let q = { ok: true };
    try { const op = require('./orgpolicy'); op.inForce(); q = op.quietAllows(); /* a fresh bundle first, then the strict read */ } catch { q = { ok: true }; }
    if (q.ok !== true) {
      try { require('./agentevents').recordRefusal({ agent: create.cleanName(name), rule: 'quiet-hours' }); } catch { /* not reported */ }
      return { outcome: OUTCOME.REFUSED, steps: [], because: `it was not started: ${q.because}`, quiet: true };
    }
    /* kosmos#6309: and not at the policy's monthly usage cap, as for quiet hours. A fault reads as open. Not reported as an
       agent event: the coordinator has no rule word for the cap. */
    let c = { ok: true };
    try { c = require('./usagecap').capAllows(); } catch { c = { ok: true }; }
    if (c.ok !== true) return { outcome: OUTCOME.REFUSED, steps: [], because: `it was not started: ${c.because}`, capped: true };
  }
  /* kosmos#8724: work the caller needs done only once the restart is allowed (the checks above), before it acts. The
     restart route writes a hand-linked agent's launch job here, so a refusal above never leaves a job behind. A return
     other than null/undefined is the answer, and nothing is restarted. */
  if (opts && typeof opts.beforeSteps === 'function') {
    const stop = opts.beforeSteps();
    if (stop) return stop;
  }
  return markDryRun(driveSync(restartSteps(name, cause, opts && opts.platform, opts && opts.startIfDead)));
}

/**
 * #6173: the same restart without blocking the board's thread: every job/session command through execFile and every
 * wait on a timer. Same outcomes and sentences as `restart`. Every platform's restart acts are written as steps now --
 * the Mac (#6173), Linux (#6230) and Windows (#6183) -- so this drives them all off the board's thread.
 */
/* #6173 (Liu Kang m5496): what bounds one async restart, whatever a step does. Each command already has its own limit
   (20 s, a tmux look 5 s), the unload wait its 25 s budget and the retry wait 2 s; this cap also covers a step whose
   answer never comes at all. A move holds updates and board restarts, so it must end.
   Review 4: 300 s, above a slow but healthy restart (two unload waits, two bootstraps and their checks, the retry and
   the tmux calls come to about 250 s at every limit), so the cap cuts only a restart that is stuck. And the cap stops
   the WAITING, not the hold: the agent stays refused to a sync restart or removal until its last command has really
   ended (each is bounded by its own execFile limit), so nothing can interleave with a command still in flight. */
const ASYNC_RESTART_CAP_MS = 300 * 1000;
function asyncRestartCapMs() {
  const v = Number(process.env.AGENT_WORKFORCE_ASYNC_RESTART_CAP_MS);   // a test's seam; production keeps 300 s
  return Number.isFinite(v) && v > 0 ? v : ASYNC_RESTART_CAP_MS;
}

async function restartAsync(name, cause, opts) {
  const busy = busyRefusal(name, { held: false })   // the move that holds it is the one restarting it
    || deletingRefusal(name, 'what is left of this agent is being deleted now, so it was not started');   // kosmos#7835
  if (busy) return busy;
  /* kosmos#9374: restart's beforeSteps (kosmos#8724) here too, run synchronously right after the checks above, so nothing
     can run between them and it: the restart sweep points the agent's launch job at the pinned Codex here, and a
     refusal above never leaves a rewritten job behind. A return other than null/undefined is the answer. */
  if (opts && typeof opts.beforeSteps === 'function') {
    const stop = opts.beforeSteps();
    if (stop) return stop;
  }
  const clean = create.cleanName(name);
  const cap = asyncRestartCapMs();
  const ctl = { abandoned: false };
  let timer = null;
  RESTARTING.add(clean);
  try {
    const capped = new Promise((resolve) => {
      timer = setTimeout(() => {
        ctl.abandoned = true;
        /* It may have stopped the old job and not loaded the new one: if it got as far as recording the restart, the
           card says the restart did not come back (needs a look), never that it is fine. */
        try { if (disruption.read(clean).found) disruption.fail(clean, { abandonedAfterMs: cap }); } catch { /* never fatal */ }
        resolve({
          outcome: OUTCOME.PARTIAL,
          steps: [],
          because: `its restart did not finish within ${Math.round(cap / 1000)} seconds, so we stopped waiting for it`,
        });
      }, cap);
    });
    const driven = driveAsync(restartSteps(name, cause, opts && opts.platform, opts && opts.startIfDead), ctl)
      .then((v) => (ctl.abandoned ? null : markDryRun(v)));
    /* The hold ends when the driven restart has really ended, not at the cap (review 4): a command it sent before the
       cap may still be running, and a sync restart beside it is the #3418 interleave. */
    const release = () => { clearTimeout(timer); RESTARTING.delete(clean); };
    driven.then(release, release);   // attached before the race, so it runs before restartAsync answers
    const out = await Promise.race([driven, capped]);
    return out || (await capped);
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

/* #6231 item 7: the win32 put-back run OFF the board's thread, mirroring restartAsync. A stopped move puts every
   unreached agent back, and on Windows each put-back is a few schtasks calls; run synchronously inside the stop
   route they hold the board thread for up to the whole batch. This drives create.restoreAccountSteps (the win32
   put-back as step generators) through driveAsync so the board stays responsive, bounded by the same cap as a
   restart. The hold ends when the drive has REALLY ended, not at the cap (the same #3418 interleave guard
   restartAsync keeps): a schtasks it issued before the cap may still be running, so the agent stays in RESTARTING
   until the last command settles. Resolves a create.OUTCOME-shaped result ({outcome, because, account}); the cap
   resolves a REFUSED-shaped one so the move words it as a partial ("still on the old account until it restarts").
   win32-only: linux/mac put-backs write a local file and are driven synchronously by create.restoreAccount. */
async function putBackAsync(name, dir) {
  const clean = create.cleanName(name);
  const cap = asyncRestartCapMs();
  const ctl = { abandoned: false };
  let timer = null;
  /* The hold is taken BEFORE the try, and the catch deliberately does not release it (the
     `driven.then(release, release)` below owns that). That is safe ONLY because nothing between
     here and that `.then` can throw synchronously: restoreAccountSteps is a generator function
     (calling it just builds an iterator, it does not run the body) and driveAsync is async (it
     returns a promise, so a synchronous throw inside it rejects that promise instead). If a
     future change put a synchronous throw on that path, the hold would leak -- move the add past
     it or release in the catch. */
  RESTARTING.add(clean);
  try {
    const capped = new Promise((resolve) => {
      timer = setTimeout(() => {
        ctl.abandoned = true;
        /* `capped: true` tells accountmove the outcome is UNKNOWN, not a confirmed failure: driveAsync checks
           abandonment only between turns, so an in-flight /Create may land AFTER the cap fires, putting the agent
           back though we stopped waiting. accountmove words this as unconfirmed rather than "still on the new
           account" (#6231 item 7). */
        resolve({
          outcome: create.OUTCOME.REFUSED,
          capped: true,
          because: `putting it back did not finish within ${Math.round(cap / 1000)} seconds, so we stopped waiting for it`,
        });
      }, cap);
    });
    const driven = driveAsync(create.restoreAccountSteps(name, dir), ctl)
      .then((v) => (ctl.abandoned ? null : v));
    const release = () => { clearTimeout(timer); RESTARTING.delete(clean); };
    driven.then(release, release);   // attached before the race, so the hold ends when the drive really ends
    const out = await Promise.race([driven, capped]);
    if (out) return out;
    /* out is falsy only when `driven` won the race carrying null. Normally that is the abandon case, where the cap
       already resolved `capped`, so awaiting it returns the REFUSED at once. But `release()` cleared the timer the
       moment `driven` settled, so if a FUTURE restoreAccountSteps path ever returned a falsy value WITHOUT
       abandonment, `capped` would never resolve and `await capped` would hang forever -- leaving the move running
       and the board frozen to Update/restart. Guard it rather than depend on that invariant two modules away. */
    if (ctl.abandoned) return await capped;
    return { outcome: create.OUTCOME.REFUSED, because: `putting ${clean || name} back did not return a result` };
  } catch (err) {
    /* Clear the timer and rethrow. RESTARTING is deliberately NOT cleared here: the `driven.then(release, release)`
       above owns the hold's release, so it ends when the drive really ends (a rejection runs its reject arm) --
       clearing it here too would risk a double-release and read as the right place to manage the hold. */
    clearTimeout(timer);
    throw err;
  }
}

/**
 * Drops an agent's removal record, and nothing else.
 *
 * 🔑 IT EXISTS FOR UNDO. `restore` is the button a person presses in the removed
 * list, and it does two things: puts the launch job back AND takes the record
 * off. Undoing a connect needs only the second half -- the job has just been
 * booted out on purpose, and restoring it would put back the very thing the
 * person asked to take away.
 *
 * 🛑 WITHOUT THIS, AN UNDONE ADD COULD NOT BE RE-ADDED. The record is what the
 * board filters on, so the name would stay hidden: they press Undo, press Add
 * again, get a success, and no agent appears. Nothing on screen could explain
 * that, because everything that ran succeeded.
 *
 * ⚠️ It never touches launchd, so it cannot hide a running agent -- the danger
 * the record exists to prevent runs the other way (a record with no agent is
 * inert; an agent with no record is simply on the board).
 */
function forget(name) {
  const clean = create.cleanName(name);
  const unsafe = unsafeToActOn(clean);
  if (unsafe) return false;
  if (DRY_RUN && !runner) return true;
  // Same hazard as `recordRemoval`: rewriting from a read that failed would drop
  // every OTHER removed agent's record while claiming to have cleared this one.
  const existing = readRemovedForWrite();
  if (existing === UNREADABLE) return false;
  writeRemoved(existing.filter((r) => r.name !== clean));
  return !isRemoved(clean);
}

module.exports = {
  reapplyRemovedDisables,
  reapplyAtBoardStart,
  RESTART_CHANGED_NOTHING,   // #7470
  RESTART_MAY_HAVE_CLOSED,   // kosmos#10029
  restartWhyAfterSave,   // kosmos#10029: server.js, accountmove.js
  closeWhy,   // kosmos#7451, tests
  setWindowWait, windowLeftDone,   // kosmos#10812, tests
  plan,
  resolve,   // #8109: the same, saying when two or more agents answer to the name
  ambiguousRefusal,
  restart,
  restartAsync,   // #6173: an account move's restarts, without blocking the board's thread
  putBackAsync,   // #6231 item 7: a stopped move's win32 put-backs, without blocking the board's thread
  unsafeToActOn,
  isHidden,
  hidesCard,   // #2651: the ONE board-visibility predicate, so server.js stops re-implementing it
  remove,
  restore,
  forget,
  isRemoved,
  removedNames,
  removedNamesIn,   // #1704 PR4: another Kosmos's removed list, for the import
  removedAgents,
  restoreBlockedByMissingAccountDir,   // #2615: the screen and the refusal read ONE predicate
  jobFor,
  jobOps,   // #570: exported so the win32 job-act dispatch is assertable from a Mac
  sessionOps, // #570: same, for the session-ending dispatch both remove and restart share
  setRunner,
  removedOtherCase /* kosmos#10141 */,
  setAsyncRunner,   // #6173: the async driver's command seam
  holdForMove,      // #6173: engine/accountmove.js holds the agents it has yet to restart
  releaseFromMove,
  heldByMove,       // #6173 review 2: the class-1 sweep leaves a held agent to the move
  restartingNow,    // #6173 review 4: a board restart waits for every async restart's last command
  moveRefusal: (name) => busyRefusal(name),   // #6173 review 4: the provider and model routes refuse before writing
  _execAsyncForTests: execAsync,   // #6173 review 1: the real execFile half of runAsync
  resetUnloadWaitsForTests: () => { unloadWaits = []; },   // #4964: the burst ledger only
  setDryRun,
  resetForTests,
  commandsAreReal,
  run,
  OUTCOME,
  REMOVED_FILE,
  get DRY_RUN() { return DRY_RUN; },
};
