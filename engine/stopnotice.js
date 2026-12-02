'use strict';
/*
 * kosmos#9705: notice, at once, a Windows agent whose supervisor ended on its own, say so, and start it again.
 *
 * The incident: reh-a's supervisor ended right after a turn with task result 0 and no line in its own log. The first
 * word from the board came 8.5 minutes later from instruction-reread's sweep ("gone"), and nothing started it again for
 * 11 hours, because a Windows agent's task has only a logon trigger: there is no launchd KeepAlive on Windows.
 *
 * The signal is the supervisor's presence record (engine/win32presence.js, #8415): `presenceByName()` maps a name to
 * true while its supervisor holds its pipe with its pid alive, and to false once that pid is dead. A clean stop removes
 * the record, so a name can also simply go missing. This module is pure: it is handed readings and answers what
 * happened; the board's tick (server.js) reads, logs and acts.
 *
 * The rules:
 *  - STOPPED: a name that read up, then read not up (false, or no record) on STOP_READINGS readings in a row. More
 *    than one, so a reading taken while a supervisor is rewriting its own record is never a stop. Told once per stop:
 *    the name is not watched again until it reads up again.
 *  - ON ITS OWN, unless something says Kosmos or a person did it: a fresh disruption record (a restart, a model,
 *    account, provider or instructions change, a world switch), a task that is switched off or gone, or a task we
 *    could not read (then we say we could not tell, and do nothing). Decided by `judge`, from answers the tick passes.
 *  - BOUNDED: at most MAX_STARTS automatic starts per name in WINDOW_MS. Past that the board does not start it again
 *    and tells the person instead, the way the crash-loop notice does (engine/crashloop.js uses the same numbers).
 */

const STOP_READINGS = 2;
const MAX_STARTS = 3;
const WINDOW_MS = 30 * 60 * 1000;

/* A tracker over successive readings. `observe(reading)` takes a Map (name -> true | false) and returns the names that
   stopped at this reading, oldest-first by insertion. A reading that is not a Map is skipped entirely (a failed read
   must never count toward a stop). */
function tracker() {
  const seen = new Map();   // name -> { up: boolean, downs: number }
  function observe(reading) {
    if (!(reading instanceof Map)) return [];
    const stopped = [];
    for (const [name, up] of reading) {
      if (up === true) seen.set(name, { up: true, downs: 0 });
    }
    for (const [name, s] of seen) {
      if (reading.get(name) === true) continue;
      if (!s.up) { seen.delete(name); continue; }   // already told, or never up: nothing to watch
      s.downs += 1;
      if (s.downs >= STOP_READINGS) { stopped.push(name); seen.delete(name); }
    }
    return stopped;
  }
  return { observe, size: () => seen.size };
}

/* Was a stop on purpose? `facts` is what the tick found for this name at the moment of the stop:
     disruption: the disruption.active() answer (an object while a Kosmos change is in progress, else null)
     task:       the win32job.taskEnabled() answer ({known, registered, enabled} or {known: false, because})
   Returns { own: true } for a stop on its own, { own: false, why } for one Kosmos or a person made, and
   { own: null, why } when we cannot tell (do nothing, say so). */
function judge(facts) {
  const f = facts || {};
  if (f.disruption && typeof f.disruption === 'object') {
    return { own: false, why: 'a Kosmos ' + (f.disruption.cause || 'restart') + ' was in progress' };
  }
  const t = f.task;
  if (!t || t.known !== true) {
    return { own: null, why: 'we could not read its task' + (t && t.because ? ' (' + t.because + ')' : '') };
  }
  if (t.registered !== true) return { own: false, why: 'its task is gone (the agent was removed)' };
  if (t.enabled !== true) return { own: false, why: 'its task is switched off (it was stopped or paused)' };
  return { own: true };
}

/* The start budget. `starts` is a Map name -> [ms of each automatic start]; returns whether one more start is allowed
   now, pruning starts older than WINDOW_MS. `record(name, now)` notes one. */
function budget() {
  const starts = new Map();
  function recent(name, now) {
    const kept = (starts.get(name) || []).filter((t) => now - t < WINDOW_MS);
    if (kept.length) starts.set(name, kept); else starts.delete(name);
    return kept;
  }
  return {
    allowed: (name, now) => recent(name, now).length < MAX_STARTS,
    record: (name, now) => { const k = recent(name, now); k.push(now); starts.set(name, k); },
    count: (name, now) => recent(name, now).length,
    firstAt: (name, now) => { const k = recent(name, now); return k.length ? k[0] : null; },
  };
}

/* The board.log line for a stop, one sentence a person can read. */
function stopLine(name, atISO, verdict, action) {
  const head = 'agent-stopped: ' + name + ' stopped at ' + atISO;
  if (verdict.own === false) return head + ' because ' + verdict.why + '; nothing to do';
  if (verdict.own === null) return head + ' and ' + verdict.why + ', so we did not start it again';
  return head + ' on its own (its supervisor is gone and no Kosmos stop or restart was in progress); ' + action;
}

/* One tick. Every dependency is passed in, so the board wires the real ones and the tests fake them:
     read()               -> Map name -> boolean (win32presence.presenceByName); a throw skips the tick
     disruption(name)     -> disruption.active(name)
     task(name)           -> win32job.taskEnabled(name)
     start(name)          -> win32job.start(name): { ok } or { ok: false, because }
     log(line)            -> one board.log line
     notify(name, id)     -> the phone's needs_you (phonenotify.happened)
     now()                -> ms
   `t` is a tracker(), `b` a budget(). Returns what it did, per stopped name, for the tests. Never throws. */
function tick(deps, t, b) {
  const d = deps || {};
  const done = [];
  let reading;
  try { reading = d.read(); } catch { return done; }
  const stopped = t.observe(reading);
  for (const name of stopped) {
    const now = d.now();
    const at = new Date(now).toISOString();
    let disruption = null; let task = null;
    try { disruption = d.disruption(name); } catch { disruption = null; }
    try { task = d.task(name); } catch (e) { task = { known: false, because: (e && e.message) || 'it threw' }; }
    const verdict = judge({ disruption, task });
    if (verdict.own !== true) {
      safe(d.log, stopLine(name, at, verdict, ''));
      done.push({ name, act: verdict.own === false ? 'deliberate' : 'unknown' });
      continue;
    }
    if (!b.allowed(name, now)) {
      const first = b.firstAt(name, now);
      safe(d.log, stopLine(name, at, verdict, 'not starting it again: it was started again ' + b.count(name, now)
        + ' times in the last ' + (WINDOW_MS / 60000) + ' min and keeps stopping; told the person'));
      safe(d.notify, name, 'stopnotice:' + name + ':' + first);
      done.push({ name, act: 'capped' });
      continue;
    }
    b.record(name, now);
    let r;
    try { r = d.start(name); } catch (e) { r = { ok: false, because: (e && e.message) || 'it threw' }; }
    if (r && r.ok) {
      safe(d.log, stopLine(name, at, verdict, 'started it again'));
      done.push({ name, act: 'started' });
    } else {
      safe(d.log, stopLine(name, at, verdict, 'tried to start it again and could not: ' + ((r && r.because) || 'no reason given')));
      done.push({ name, act: 'start-failed' });
    }
  }
  return done;
}

function safe(fn, ...args) { try { if (typeof fn === 'function') fn(...args); } catch { /* a log or notice never stops the tick */ } }

module.exports = { STOP_READINGS, MAX_STARTS, WINDOW_MS, tracker, judge, budget, stopLine, tick };
