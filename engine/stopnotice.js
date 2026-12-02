'use strict';
/*
 * kosmos#9705: notice, at once, a Windows agent whose supervisor ended on its own, say so, and start it again.
 *
 * The incident: reh-a's supervisor ended right after a turn with task result 0 and no line in its own log. The first
 * word from the board came 8.5 minutes later from instruction-reread's sweep ("gone"), and nothing started it again for
 * 11 hours, because a Windows agent's task has only a logon trigger: there is no launchd KeepAlive on Windows.
 *
 * The signal is the supervisor's presence record (engine/win32presence.js, #8415), read with `detail`:
 * presenceByName({ detail: true }) maps a name to true (its supervisor holds its pipe, pid alive), false (its pid is
 * dead) or null (it decides nothing: a busy pipe, a record that cannot be read), and leaves a name out only when its
 * record file is really gone (a clean stop removes it). It THROWS when the folder exists and cannot be listed, so a
 * failed look is skipped, never "every agent stopped". This module is pure: it is handed readings and answers what
 * happened; the board's tick (server.js) reads, logs and acts.
 *
 * The rules:
 *  - STOPPED: a name that read up, then read false or went missing on STOP_READINGS readings in a row. A null reading
 *    counts for nothing either way. Told once per stop: the name is not watched again until it reads up again.
 *  - ON ITS OWN, unless something says Kosmos or a person did it: a disruption record (a restart, a model, account,
 *    provider or instructions change, a world switch) the agent has not come back from, a task that is switched off or
 *    gone, or a task we could not read (then we say we could not tell, and try again next reading). Decided by `judge`.
 *    "Came back" is decided by the supervisor's pid, never by time alone: the supervisor last seen up must have been
 *    FIRST seen after the change began, so it is the new one. An old supervisor still up after the change began (it can
 *    take seconds to die) is not a return, and its death is the change's own.
 *  - TRIED AGAIN: a reading we could not judge (its task unreadable) or a start that failed puts the name back, so the
 *    next reading that still finds it down judges it again. Bounded like the starts: MAX_STARTS tries in WINDOW_MS, then
 *    it is said and told to the person. One slow schtasks call must never leave an agent down for good.
 *  - BOUNDED: at most MAX_STARTS automatic starts per name in WINDOW_MS. Past that the board does not start it again
 *    and tells the person instead, the way the crash-loop notice does (engine/crashloop.js uses the same numbers).
 *  - SEEN BACK: after a start the name is expected up within COMEBACK_MS. One that never comes back is said and told to
 *    the person: a start that did nothing (a leftover process holding the task, a supervisor that dies before its
 *    record) is the incident itself, and must not read as "started it again" and end there.
 */

const STOP_READINGS = 2;
const MAX_STARTS = 3;
const WINDOW_MS = 30 * 60 * 1000;
const COMEBACK_MS = 90 * 1000;

/* The causes disruption.js records, in words a person reads. An unknown one reads as a restart, as disruption.js does. */
const CAUSE_WORDS = { restart: 'restart', model: 'model change', provider: 'provider change', account: 'account change', instructions: 'instructions change' };

/* A tracker over successive readings. `observe(reading, now, pids)` takes a Map (name -> true | false | null) and,
   optionally, a Map name -> supervisor pid for the names read up. It returns { stopped: [{ name, upAt, pidSince }],
   missing: [name] }: the names that stopped at this reading (upAt: when last seen up; pidSince: when the supervisor last
   seen up was first seen, null when no pid was known), and the names started again (`expect`) that have not come back
   by their deadline. A reading that is not a Map is skipped entirely (a failed read must never count toward a stop). */
function tracker() {
  const seen = new Map();      // name -> { downs, upAt, pid, pidSince }
  const expected = new Map();  // name -> deadline (ms)
  function observe(reading, now, pids) {
    const out = { stopped: [], missing: [] };
    if (!(reading instanceof Map)) return out;
    for (const [name, v] of reading) {
      if (v !== true) continue;
      const pid = pids instanceof Map && Number.isInteger(pids.get(name)) ? pids.get(name) : null;
      const was = seen.get(name);
      const pidSince = pid === null ? null : (was && was.pid === pid && was.pidSince !== null ? was.pidSince : now);
      seen.set(name, { downs: 0, upAt: now, pid, pidSince });
      expected.delete(name);
    }
    for (const [name, s] of seen) {
      if (!reading.has(name) || reading.get(name) === false) {
        s.downs += 1;
        if (s.downs >= STOP_READINGS) { out.stopped.push({ name, upAt: s.upAt, pidSince: s.pidSince, pid: s.pid }); seen.delete(name); }
      }
      // true: set above; null: decides nothing, so neither counts nor clears a count
    }
    for (const [name, deadline] of expected) {
      if (now >= deadline) { out.missing.push(name); expected.delete(name); }
    }
    return out;
  }
  return {
    observe,
    expect: (name, now) => { expected.set(name, now + COMEBACK_MS); },
    /* Put a stop back to be judged again at the next reading that still finds it down (a reading we could not judge,
       or a start that failed). Its last-up facts are kept, so the next judgement sees what this one saw. */
    retry: (stop) => { if (!seen.has(stop.name)) seen.set(stop.name, { downs: STOP_READINGS - 1, upAt: stop.upAt, pid: stop.pid, pidSince: stop.pidSince }); },
    size: () => seen.size,
  };
}

/* Was a stop on purpose? `facts` is what the tick found for this name at the moment of the stop:
     disruption: the disruption.active() answer (an object while a Kosmos change is on file, else null)
     task:       the win32job taskEnabled answer ({known, registered, enabled} or {known: false, because})
     pidSince:   when the supervisor last seen up was first seen (ms), from the tracker; null when no pid was known
   Returns { own: true } for a stop on its own, { own: false, why } for one Kosmos or a person made, and
   { own: null, why } when we cannot tell (do nothing, say so). */
function judge(facts) {
  const f = facts || {};
  const d = f.disruption;
  if (d && typeof d === 'object') {
    const began = Date.parse(d.startedAt);
    /* A change it already came back from: the supervisor last seen up was first seen after the change began, so it is
       the new one. No pid, or a record with no readable start, is taken as current (the safe side: do nothing). */
    const cameBack = Number.isFinite(began) && Number.isFinite(f.pidSince) && f.pidSince > began;
    if (!cameBack) return { own: false, why: 'a Kosmos ' + (CAUSE_WORDS[d.cause] || 'restart') + ' was in progress' };
  }
  const t = f.task;
  if (!t || t.known !== true) {
    return { own: null, why: 'we could not read its task' + (t && t.because ? ' (' + t.because + ')' : '') };
  }
  if (t.registered !== true) return { own: false, why: 'its task is gone (the agent was removed)' };
  if (t.enabled !== true) return { own: false, why: 'its task is switched off (it was stopped or paused)' };
  return { own: true };
}

/* The start budget: per name, the times of its automatic starts inside WINDOW_MS. */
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

function toldWords(told) { return told ? 'told the person' : 'the person could not be told (phone notices off or not set up)'; }

/* One tick. Every dependency is passed in (any may return a promise), so the board wires the real ones and the tests
   fake them:
     read(pids)           -> Map name -> true | false | null (win32presence.presenceByName({ detail: true, pids })),
                             filling `pids` with each up name's supervisor pid; a throw skips the tick
     disruption(name)     -> disruption.active(name)
     task(name)           -> win32job.taskEnabledAsync(name)
     start(name)          -> win32job.startAsync(name): { ok } or { ok: false, because }
     log(line)            -> one board.log line
     notify(name, id)     -> the phone's needs_you; true when it was handed on
     now()                -> ms
   `t` is a tracker(), `b` a budget(). Resolves to what it did, per name, for the tests. Never rejects. */
async function tick(deps, t, b) {
  const d = deps || {};
  const done = [];
  let reading;
  const pids = new Map();
  try { reading = await d.read(pids); } catch { return done; }
  const seenAt = d.now();
  const { stopped, missing } = t.observe(reading, seenAt, pids);
  for (const name of missing) {
    const told = await safe(d.notify, name, 'stopnotice-missing:' + name + ':' + seenAt);
    await safe(d.log, 'agent-stopped: ' + name + ' was started again and has not come back after ' + (COMEBACK_MS / 1000)
      + ' s; ' + toldWords(told));
    done.push({ name, act: 'not-back' });
  }
  for (const stop of stopped) {
    const name = stop.name;
    const now = d.now();
    const at = new Date(now).toISOString();
    let disruption = null; let task = null;
    try { disruption = await d.disruption(name); } catch { disruption = null; }
    try { task = await d.task(name); } catch (e) { task = { known: false, because: (e && e.message) || 'it threw' }; }
    const verdict = judge({ disruption, task, pidSince: stop.pidSince });
    if (verdict.own === false) {
      await safe(d.log, stopLine(name, at, verdict, ''));
      done.push({ name, act: 'deliberate' });
      continue;
    }
    if (verdict.own === null) {
      /* Could not tell: tried again at the next reading, within the same budget as the starts. */
      if (!b.allowed(name, now)) {
        const told = await safe(d.notify, name, 'stopnotice-unknown:' + name + ':' + b.firstAt(name, now));
        await safe(d.log, stopLine(name, at, verdict, '') + '; gave up after ' + b.count(name, now) + ' tries in the last '
          + (WINDOW_MS / 60000) + ' min; ' + toldWords(told));
        done.push({ name, act: 'unknown-gave-up' });
        continue;
      }
      b.record(name, now);
      t.retry(stop);
      await safe(d.log, stopLine(name, at, verdict, '') + '; will look again');
      done.push({ name, act: 'unknown' });
      continue;
    }
    if (!b.allowed(name, now)) {
      const first = b.firstAt(name, now);
      const told = await safe(d.notify, name, 'stopnotice:' + name + ':' + first);
      await safe(d.log, stopLine(name, at, verdict, 'not starting it again: it was started again ' + b.count(name, now)
        + ' times in the last ' + (WINDOW_MS / 60000) + ' min and keeps stopping; ' + toldWords(told)));
      done.push({ name, act: 'capped' });
      continue;
    }
    b.record(name, now);
    let r;
    try { r = await d.start(name); } catch (e) { r = { ok: false, because: (e && e.message) || 'it threw' }; }
    if (r && r.ok) {
      t.expect(name, d.now());   // from when the start returned: a slow schtasks does not eat the comeback window
      await safe(d.log, stopLine(name, at, verdict, 'started it again'));
      done.push({ name, act: 'started' });
    } else {
      t.retry(stop);   // tried again at the next reading still down, within the budget (this start counted)
      await safe(d.log, stopLine(name, at, verdict, 'tried to start it again and could not: ' + ((r && r.because) || 'no reason given') + '; will try again'));
      done.push({ name, act: 'start-failed' });
    }
  }
  return done;
}

/* A log or notice never stops the tick; resolves to what it returned (false when it threw). */
async function safe(fn, ...args) { try { return typeof fn === 'function' ? Boolean(await fn(...args)) : false; } catch { return false; } }

module.exports = { STOP_READINGS, MAX_STARTS, WINDOW_MS, COMEBACK_MS, CAUSE_WORDS, tracker, judge, budget, stopLine, tick };
