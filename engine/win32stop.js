'use strict';
/**
 * Ending a Windows agent's session: the analog of `tmux kill-session` (#570).
 *
 * 🛑 THE HALF OF `remove.js` THAT WAS STILL MAC-SHAPED. #570 ported the JOB-level
 * acts (`win32job.disable/end/enable/start`), so a Windows removal correctly
 * stopped the thing that STARTS an agent -- and then reached for tmux to end the
 * agent itself:
 *
 *      it was not set to start on its own, so there was nothing to turn off  ok
 *      closed its window                                                     FAILED
 *
 * That is R6 of the dress rehearsal, and it is also every restart: `restartInner`
 * ends the session and lets the supervisor bring it back, so with no win32 arm
 * the Restart button could not work either. On this platform an agent is a
 * spawned process with a HIDDEN CONSOLE (see win32launch), not a pane, so ending
 * it is ending that process.
 *
 * 🔑 STOPPING AN AGENT IS STILL NOT THIS. `win32job`'s header draws the line and
 * it holds here: killing the process is a DEATH, and the supervisor is supposed
 * to answer a death by restarting -- which is why `remove` disables the task
 * BEFORE calling this, and why `restart` deliberately does not. This module is
 * only the kill; whether the agent comes back is the job's business, and the
 * ordering at the call sites is what makes "stopped" mean stopped.
 *
 * ⚠️ `/T`, BECAUSE THE PID IS THE AGENT, NOT THE TREE. `claude agents --json`
 * reports the Claude process's own pid; that process has children (its tool
 * subprocesses, anything it spawned), and on Windows killing a parent does not
 * touch them. Ending a tmux session takes down everything in the pane, so the
 * faithful analog is the tree, not the one process. Without `/T` a removal would
 * leave the agent's children running and orphaned.
 *
 * ⚠️ THE LOOK-AGAIN ASKS THE PROCESS, NOT `agents --json`, and this is a
 * deliberate departure from the Mac's shape rather than an oversight. The Mac
 * re-asks tmux `has-session` because tmux is the authority on its own sessions.
 * Here the authority on whether a process is gone is the process table:
 * `agents --json` is a REGISTRY, and a registry can lag a process's death by a
 * tick. Re-reading it would report "still there" over a kill that worked -- and a
 * false failure is not harmless in either caller: removal answers PARTIAL ("it is
 * still going") over a stopped agent, and restart clears the disruption record
 * and refuses a restart that in fact happened. The pid is what we acted on, and
 * it answers instantly.
 *
 * 📌 PID REUSE IS THE RESIDUAL RACE, and it is stated rather than hidden: between
 * the kill and the look-again Windows could in principle hand that pid to
 * something else, and we would read the agent as still alive and report a
 * failure. That is the SAFE direction (we under-claim), it needs a pid to be
 * recycled inside a few milliseconds, and the Mac carries the same class of race
 * with a session name. It is not worth a second mechanism.
 *
 * ⚠️ REUSE BEFORE THE KILL IS THE OTHER DIRECTION, AND IT IS NOT SAFE (kosmos#7451): the pid comes from the list of
 * running agents, which can be stale mid-restart, and taskkill /T then ends whatever holds that pid now, with its
 * tree. This process and the one that started it are never ended (isOwn, below); anything else is noted.
 */
const cp = require('node:child_process');

const liveExec = require('./live-execution');
const win32live = require('./win32live');
const win32sessions = require('./win32sessions');

/* #6183: the timeout for every taskkill this module runs -- the sync run()'s own execFileSync and the async
   endSteps, which yields the taskkill to remove.js's run() -- so the two share one value and cannot drift. */
const TASKKILL_TIMEOUT_MS = 20000;

/* The command seam, in the shape win32job uses: tests replace it, production
   shells taskkill. Returns { ok, out, code } and never throws, so every caller
   reports rather than unwinds. */
let runFn = null;
function setRunner(fn) { runFn = typeof fn === 'function' ? fn : null; }
function run(args) {
  if (runFn) return runFn(args);
  /* 🛑 #1598's GATE, AND THIS MODULE IS SQUARELY ITS SUBJECT. That card's own
     header names `tmux kill-session` as the thing it exists to stop a test from
     running against the operator's live fleet -- and this function is that verb
     on this platform, against a pid rather than a session name. A new module
     that shells a FORCED TREE KILL is the last place to leave outside a
     fail-closed design, so it opts in the same way `remove.js` does: production
     states its intent once, everything else refuses or dry-runs.

     A dry-run returns ok, and the look-again then correctly reports the process
     as still there -- so a dry-run reads as "we could not close it" rather than
     as a kill that happened, which is the honest direction and matches what
     `remove.js` documents about its own dry-run. */
  if (!liveExec.liveExecutionAllowed()) {
    liveExec.refuseOrWarn('engine/win32stop.js', 'taskkill.exe', args);
    return { ok: true, out: '', dryRun: true };
  }
  try {
    const out = cp.execFileSync('taskkill.exe', args, { encoding: 'utf8', timeout: TASKKILL_TIMEOUT_MS });
    return { ok: true, out: String(out || '') };
  } catch (e) {
    return { ok: false, out: failedOutput(e), code: (e && e.status) };
  }
}
/* kosmos#9373: what a failed taskkill said, from BOTH streams: with /T its SUCCESS lines go to stdout and its ERROR lines
   to stderr, so keeping one stream hid our own pid's ERROR line behind a child's SUCCESS. Stderr first, so the first
   line (which finishKill quotes as the reason) is the error; the message only when neither stream has text. */
function failedOutput(e) {
  const streams = [e && e.stderr, e && e.stdout].map((x) => (x == null ? '' : String(x))).filter((x) => x.trim());
  return streams.length ? streams.join('\n') : String((e && e.message) || '');
}

/* The look-again seam, separate from the command seam because it is a different
   question asked of a different authority (see the header). Default: signal 0,
   which delivers nothing and merely asks whether the pid can be signalled --
   ESRCH means gone, and that is the answer we want. */
let aliveFn = null;
function setAlive(fn) { aliveFn = typeof fn === 'function' ? fn : null; }

/**
 * The decision itself: given what `process.kill(pid, 0)` threw, is the process
 * still there?
 *
 * ⚠️ ESRCH is the ONLY code that means gone. EPERM means the process is very much
 * there and we may not signal it -- reading that as "gone" would report a
 * successful kill over a live agent, which is the one answer this module must
 * never give. Anything we cannot interpret is treated as still alive, the
 * fail-closed direction.
 *
 * 🔑 A PURE FUNCTION, AND THAT IS THE POINT -- the same reason `win32launch`
 * keeps `childEnv` and `argvFor` pure. Its first test asserted the rule through a
 * real pid, chosen by measuring Windows (pid 4 is System there: alive, and not
 * ours to signal). That test then FAILED ON THE FLEET'S MACS, where pid 4 answers
 * ESRCH -- a guard about platform behaviour that only held on one platform, which
 * is this lane's own recurring defect turned on its own test. The rule is about
 * the error code, so it is asserted on the error code.
 */
/* The rule itself lives in win32orphan, the one reading of "is that pid still
   here" that the board's restart and the host watch also use. */
function aliveFromError(e) { return require('./win32orphan').aliveFromError(e); }

function alive(pid) {
  if (aliveFn) return Boolean(aliveFn(pid));
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return aliveFromError(e);
  }
}

/* The live-read seam, module-level for the same reason win32job's runner is: the
   win32 arm of `remove.js` is asserted FROM THE FLEET'S MACS by passing
   `platform: 'win32'`, and without a seam here that assertion would run a real
   `claude agents --json` against the operator's own machine -- the #1598 hazard,
   one module over. Production reads for real. */
let liveFn = null;
function setLive(fn) { liveFn = typeof fn === 'function' ? fn : null; }
function liveByName(opts) {
  if (liveFn) return liveFn(opts);
  return win32live.byName(opts);
}

/**
 * Resolve the board's name to the live session behind it.
 *
 * Returns { found: true, sessionId, pid } / { found: false } when the look
 * succeeded and nothing owned is running under that name / { unknown: true } when
 * the live list could not be read at all -- the three worlds `remove.js` already
 * insists on keeping apart.
 */
function resolve(name, opts) {
  return resolveFrom(liveByName(opts), name);
}
/* kosmos#9403: what a live map says about one name, shared by resolve and endSteps' read. */
function resolveFrom(map, name) {
  // A failed look is an UNKNOWN, never "nothing is running".
  if (!map) return { unknown: true, found: false };
  const hit = map.get(String(name));
  if (!hit) return { unknown: false, found: false };
  /* A live entry with no usable pid is an UNKNOWN too, not a miss: something
     owned IS running under this name and we have no way to end it, so saying
     "nothing to stop" would be the false-zero one layer down. */
  // kosmos#10029: `noPid` tells this apart from a list that could not be read (it WAS read, and it is running).
  if (!Number.isInteger(hit.pid) || hit.pid <= 0) return { unknown: true, noPid: true, found: false };
  return { unknown: false, found: true, sessionId: hit.sessionId, pid: hit.pid };
}

/**
 * End the session running under this name. The `tmux kill-session` analog.
 *
 * Returns { ok: true } when the session is gone -- including when it was already
 * gone before we asked, which is the same posture `win32job.end` takes toward a
 * task that is not running and the Mac takes toward `kill-session`'s exit 1.
 * Returns { ok: false, because } otherwise, and NEVER throws.
 */
function end(name, opts) {
  const found = resolve(name, opts);
  if (found.unknown) {
    if (found.noPid) return { ok: false, because: 'we could not find which program on this computer it is', noPid: true };   // kosmos#10029
    return { ok: false, because: 'we could not check what is running on this computer', unknown: true };
  }
  // Nothing owned is running under that name: the end state we wanted.
  if (!found.found) return { ok: true, already: true };
  return killAndForget(found.pid, found.sessionId);
}

/* A bounded synchronous park, the shape chat.js and filelock.js already use:
   Atomics.wait on a private buffer blocks this thread for the timeout with no
   busy loop. Seamed so a test never actually sleeps. */
const PARK = new Int32Array(new SharedArrayBuffer(4));
let parkFn = null;
function setPark(fn) { parkFn = typeof fn === 'function' ? fn : null; }
function park(ms) {
  if (parkFn) { parkFn(ms); return; }
  try { Atomics.wait(PARK, 0, 0, ms); } catch { /* a park we cannot take is not a failure */ }
}

/**
 * End the session with THIS id, waiting for it to appear if it has not yet.
 *
 * 🛑 WHY THIS IS NOT `end(name)`, AND THE DIFFERENCE IS THE WHOLE POINT. `end`
 * asks an open question -- "is anything of ours running under this name?" -- and
 * an empty answer is a legitimate "nothing is". This asks a closed one: the
 * caller JUST LAUNCHED this session and holds its id, so "it is not in the live
 * list" does not mean it is not running. It means NOT YET.
 *
 * ⚠️ A win32 agent takes ~5s to register (measured, see win32launch). A rollback
 * that reads the list once, immediately, sees nothing and concludes there is
 * nothing to stop -- and walks away from a live agent it started. That is the
 * false-zero this module family exists to refuse, one layer up: positive
 * knowledge that a launch happened outranks an empty look.
 *
 * So it polls to `waitMs` before giving up, and giving up is reported as a
 * FAILURE with a sentence, never as "already gone".
 */
function endSession(sessionId, opts) {
  const o = opts || {};
  const waitMs = Number.isFinite(o.waitMs) ? o.waitMs : 12000;
  const stepMs = Number.isFinite(o.stepMs) ? o.stepMs : 500;
  let waited = 0;
  for (;;) {
    const map = liveByName(o);
    if (map) {
      for (const hit of map.values()) {
        if (hit && hit.sessionId === sessionId) {
          if (!Number.isInteger(hit.pid) || hit.pid <= 0) {
            return { ok: false, because: 'it is running but we could not find its process' };
          }
          return killAndForget(hit.pid, sessionId);
        }
      }
    }
    if (waited >= waitMs) break;
    park(Math.min(stepMs, waitMs - waited));
    waited += stepMs;
  }
  /* ⚠️ NOT `{ok:true}`. It may have died on its own, in which case there was
     nothing to end -- but it may equally be a session that is slow to register,
     and we cannot tell those apart. The caller launched it, so the honest answer
     is that we could not confirm it stopped. */
  return { ok: false, because: 'we started it, but it never appeared in the list of running agents, so we could not stop it' };
}

/* The kill RESULT parse, the look-again, and the record -- shared by the sync killAndForget and the async
   endSteps (#6183), so the two cannot drift. `r` is the taskkill result in the { ok, out, code } shape (the sync
   run() produces it directly; the async step normalizes remove.js's result to it first). */
function finishKill(r, pid, sessionId) {
  /* taskkill answers 128 for a pid that is not there, which is success for us -- the same "already in the end state"
     reading as launchd's exit 3. The text is read too, because taskkill's exit codes are not uniform across Windows
     builds: since kosmos#9373 only through taskkillSaid, which reads a line as ours only when it names OUR pid (or is
     the whole-command INFO answer). The output now carries stderr, and with /T a child that left mid-kill prints its
     own "no running instance", which says nothing about ours. A bare "not found" naming no pid reads as could not
     close: the fail-closed direction, chosen because it is closed, not because it is free (a false
     failure makes a removal PARTIAL and refuses a restart that happened; see the header). */
  // taskkillSaid alone decides, so a 128 that also shows a child still alive is not read as gone (it checks that first).
  const gone = r.ok || taskkillSaid(r, pid) !== 'failed';   // ours ended, or ours was not there: the look-again decides
  if (!gone) {
    /* kosmos#7451: flags so remove.js can say it plainly (taskkill's text stays in the board log).
       - `windowsRefused`: Windows gave a reason (access denied, say) on the line naming OUR pid.
       - `childRefused`: it gave one only for something in our tree (with /T; as reasonOf reads it, #9373).
       - `taskkillUnclear`: neither (a timeout, or no reason): we do not know whether it closed.
       A "no running instance" reason on our line is ours already gone, not a refusal: alone, taskkillSaid reads it as
       gone first, but beside a child's refusal (with /T) it reaches here, so `refused` skips it too (review 7). */
    const out = String((r && r.out) || '');
    const refused = new RegExp('with PID ' + Number(pid) + '\\b[^\\r\\n]*could not be terminated[^\\r\\n]*\\r?\\nReason: (?!There is no running instance)', 'i').test(out);
    const childRefused = !refused && /could not be terminated[^\r\n]*\r?\nReason: (?!There is no running instance)/i.test(out);
    // `partEnded`: /T ended something in its tree (a SUCCESS line) even though the stop failed, so part of it may be gone.
    return { ok: false, because: 'we could not close it (' + reasonOf(r.out, pid) + ')', windowsRefused: refused, childRefused,
      taskkillUnclear: !refused && !childRefused, partEnded: /^SUCCESS:/im.test(out) };
  }

  /* ⚠️ LOOK AGAIN. The kill's own answer is not evidence the process has gone --
     the rule both Mac call sites already carry, and the one that stops a removal
     being reported over a live agent. */
  if (alive(pid)) {
    // kosmos#7451: `stillRunning` marks a reason that only repeats remove.js's own "still going", so it is not said twice.
    // (The look-again here is the only failure end/endSteps return with it; endSession's "it is running but..." is not.)
    return { ok: false, because: 'it is still running after we asked it to close', stillRunning: true };
  }

  /* Drop the ownership record for the session we just ended. On the Mac the tmux
     `@kosmos_agent` option dies WITH the session, so the ownership claim cannot
     outlive the thing it described; here the record is a file, so nothing expires
     it unless we do. It matters most on RESTART, which ends a session and lets the
     supervisor start another under the same name: leaving the old entry is exactly
     the duplicate-name case win32live documents, where two sessionIds carry one
     name and the later-iterated one wins the key silently.

     Best-effort, and deliberately not gated on: the session IS gone, which is what
     was asked. A failed record write leaves a stale entry -- untidy, and harmless
     to the roster because nothing live matches it -- and reporting the kill as a
     failure over it would be far worse, since the caller would then tell somebody
     their agent is still running when it is not. */
  if (sessionId) win32sessions.forget(sessionId);

  return { ok: true };
}

/* kosmos#7451: a board on the Windows box vanished seconds after an agent's task was ended (Homer, 10-28, run 107):
   its host conhost was gone, so it left (win32orphan). The pid ended here comes from the list of running agents, and
   taskkill /T ends a pid and everything recorded as its child; Windows reuses pids. So a pid is never ended when it is
   this process or the process that started it, and every real end is noted in the board log (win32-logs), so the next
   loss names the pid that was ended just before it. Only a DIRECT pid match is refused. taskkill /T follows recorded
   parent pids, which Windows does not check against creation times, so a pid (stale or current) that is an ancestor of
   this process, or that equals the recorded parent of something above it, can still reach it; the note shows that.
   remove.js's removal and restart put the reason in what the person reads (sessionOps keeps `because`), and the
   board log has the note.
   The guard protects the process that CALLS a stop: today that is always the board (remove.js, create's rollback),
   where process.ppid is the host conhost win32orphan watches. Another caller would protect itself, not the board.
   `ownPids` and `note` are seams; production reads the real ones, and writes a note only where a real taskkill may
   run (#1598's gate), never in a test run.
   Known residual: process.ppid is the parent at start. If that parent is gone and Windows hands its pid to an agent,
   that agent's stops are refused until this process restarts. A task-started board leaves when its parent goes
   (win32orphan), so this needs a board started some other way; checking the parent is alive cannot tell a reused pid. */
let ownPidsFn = null;
function setOwnPids(fn) { ownPidsFn = typeof fn === 'function' ? fn : null; }
let noteFn = null;
function setNote(fn) { noteFn = typeof fn === 'function' ? fn : null; }
function note(text) {
  try {
    if (noteFn) { noteFn(text); return; }
    if (process.platform === 'win32' && liveExec.liveExecutionAllowed() && !liveExec.inTestRun()) require('./win32boardwatch').boardLogNote(text);
  } catch { /* the note is a courtesy: it never changes what the stop does */ }
}
function isOwn(pid) {
  let own;
  try { own = ownPidsFn ? ownPidsFn() : [process.pid, process.ppid]; } catch { own = [process.pid, process.ppid]; }
  return (Array.isArray(own) ? own : []).some((p) => Number.isInteger(p) && p > 0 && p === pid);
}
/* Written for a person: a removal or restart that met it says it in its answer (remove.js sessionOps, kosmos#7451). */
const OWN_PID_BECAUSE = 'Kosmos found the wrong program listed for it and did not close anything; if this keeps happening, restart Kosmos by opening it from the Start menu, or by signing out of Windows and signing back in';
function refuseOwn(pid, sessionId) {
  note('stop refused: pid ' + pid + ' (session ' + (sessionId || 'unknown') + ') is this process or the one that started it (kosmos#7451)');
  return { ok: false, because: OWN_PID_BECAUSE, ownPid: true };
}
/* kosmos#9373: the line worth quoting from a failed taskkill: the error naming OUR pid with its "Reason:" line, else
   the first "could not be terminated" error with its reason, else the first line. With /T a child's line can come
   first, and the cause is on the line after the error. */
function reasonOf(text, pid) {
  const lines = String(text || '').trim().split(/\r?\n/).map((l) => l.trim());
  const withReason = (i) => (lines[i + 1] && /^Reason:/i.test(lines[i + 1]) ? lines[i] + ' ' + lines[i + 1] : lines[i]);
  // First the line that made it a failure: something that could not be ended for a reason other than being gone.
  const live = lines.findIndex((l, i) => /could not be terminated/i.test(l) && /^Reason:/i.test(lines[i + 1] || '')
    && !/no running instance/i.test(lines[i + 1]));
  if (live >= 0) return withReason(live);
  const ours = lines.findIndex((l) => /^ERROR:/i.test(l) && new RegExp('(with PID |process ")' + Number(pid) + '\\b', 'i').test(l));
  if (ours >= 0) return withReason(ours);
  const any = lines.findIndex((l) => /could not be terminated/i.test(l));
  if (any >= 0) return withReason(any);
  return lines[0] || '';
}
/* What taskkill itself said, apart from the look-again after it: "no such process" (128, or its words) is the sign of a
   stale pid this card hunts, and reading it as "ended" would hide it. `r` is in finishKill's { ok, out, code } shape. */
function taskkillSaid(r, pid) {
  /* Anchored to OUR pid: with /T a child that left during the kill prints its own "no running instance" line beside
     the SUCCESS lines, and that must not read as the stale-pid sign. */
  const out = String((r && r.out) || '');
  if (r && r.ok) return 'ended it';
  /* Something in the tree could not be ended for a reason other than being gone already (access denied, say): /T did
     not do its job, so this is a failure even when ours ended. */
  if (/could not be terminated[^\r\n]*\r?\nReason: (?!There is no running instance)/i.test(out)) return 'failed';
  // A stream cut right after another process's "could not be terminated" line (no Reason after it) may hide a live
  // child: a failure too.
  const lines = out.split(/\r?\n/).map((l) => l.trim());
  const oursLine = new RegExp('with PID ' + Number(pid) + '\\b', 'i');
  if (lines.some((l, i) => /could not be terminated/i.test(l) && !oursLine.test(l) && !/^Reason:/i.test(lines[i + 1] || ''))) return 'failed';
  if (new RegExp('SUCCESS:[^\\r\\n]*with PID ' + Number(pid) + '\\b', 'i').test(out)) return 'ended it';
  if (new RegExp('process "' + Number(pid) + '" not found', 'i').test(out)) return 'no such process';
  if (new RegExp('with PID ' + Number(pid) + '\\b[^\\r\\n]*could not be terminated[^\\r\\n]*\\r?\\nReason: There is no running instance', 'i').test(out)) return 'no such process';
  if (r && r.code === 128) return 'no such process';   // finishKill reads 128 as gone too
  /* Our tree was being ended (a child of ours reported ended) and nothing failed: the async runner cuts each stream at
     2000 characters and /T lists the children first, so our own SUCCESS line can be cut off. The look-again decides. */
  // Only with a real exit code: a timeout (no code) also leaves a partial reply of children, and that stays a failure.
  if (Number.isInteger(r && r.code) && new RegExp('SUCCESS:[^\\r\\n]*child process of PID ' + Number(pid) + '\\b', 'i').test(out)) return 'ended it';
  // Kept to match #6243's earlier reading (it pins this text as gone): it names no pid, so no child's line can be it.
  if (/^INFO: No running instance/im.test(out)) return 'no such process';
  return 'failed';
}
function noteEnd(pid, sessionId, result, dryRun, said) {
  if (dryRun) return result;   // nothing was ended, so there is nothing to note
  note('stop: pid ' + pid + ' (session ' + (sessionId || 'unknown') + '), taskkill /T ' + said + '; afterwards '
    + (result.ok ? 'gone' : 'not gone, ' + result.because));
  return result;
}

/** The kill, the look-again, and the record -- shared by both entry points. */
function killAndForget(pid, sessionId) {
  if (isOwn(pid)) return refuseOwn(pid, sessionId);
  const r = run(['/PID', String(pid), '/T', '/F']);
  return noteEnd(pid, sessionId, finishKill(r, pid, sessionId), Boolean(r && r.dryRun), taskkillSaid(r, pid));
}

/* #6183: `end` as an async step, for the restart body's async session close (sessionOps('win32').endSteps). The
   pid resolution (resolve -> liveByName) is a READ, done in the generator; only the taskkill is yielded, so
   remove.js's runAsync runs it off the board's thread. The look-again and the forget are the SAME finishKill the
   sync path uses. Mirrors end() decision-for-decision; returns the same shapes. */
function* endSteps(name, opts) {
  /* kosmos#9403: the live read is yielded as a call, so the async driver answers it with win32live.byNameAsync (an
     execFile of `claude agents --json`) and the board's thread is not held while it runs; the sync driver calls
     byName as before. The test seam (setLive) still answers directly, as it does for end(). */
  const found = liveFn ? resolve(name, opts)
    : resolveFrom(yield { call: { sync: () => win32live.byName(opts), async: () => win32live.byNameAsync(opts) } }, name);
  if (found.unknown) return found.noPid ? { ok: false, because: 'we could not find which program on this computer it is', noPid: true }   // kosmos#10029
    : { ok: false, because: 'we could not check what is running on this computer', unknown: true };
  if (!found.found) return { ok: true, already: true };
  if (isOwn(found.pid)) return refuseOwn(found.pid, found.sessionId);
  const r = yield { exec: ['taskkill.exe', ['/PID', String(found.pid), '/T', '/F'], { timeout: TASKKILL_TIMEOUT_MS }] };
  const stepResult = require('./win32job').win32StepResult(r);
  /* What taskkill said is read from BOTH streams here: its SUCCESS lines go to stdout and its ERROR lines to stderr,
     and the normalised result keeps only one of them on a failure. */
  const both = stepResult.ok ? stepResult : { ok: false, code: stepResult.code, out: failedOutput(r) || stepResult.out };   // on a failure, the same two streams the sync run() keeps
  return noteEnd(found.pid, found.sessionId, finishKill(both, found.pid, found.sessionId), Boolean(r && r.dryRun), taskkillSaid(both, found.pid));
}

module.exports = { end, endSteps, endSession, resolve, aliveFromError, setRunner, setAlive, setLive, setPark, setOwnPids /* kosmos#7451, tests */, setNote /* kosmos#7451, tests */, failedOutput /* kosmos#9373, tests */ };
