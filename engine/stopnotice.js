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
 *  - TRIED AGAIN: a reading we could not judge (its task unreadable) or a start that failed puts the name back, judged
 *    again after RETRY_DELAYS_MS (next look, then 1, 2 and 5 min), on its own count, never the start budget; past the
 *    last wait it is said, with what happened, and told to the person. A Task Scheduler stall must never use up the
 *    starts, be reported as "started again", or leave an agent down without a word.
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
/* disruption.WINDOW_MS (pinned equal by the tests): how long a change on file excuses a stop. A stop it excused is
   looked at again once it has run out, at most RECHECKS times. */
const DISRUPTION_WINDOW_MS = 180 * 1000;
const RECHECKS = 3;
/* Readings in a row that cannot decide (its pid alive, its pipe gone) before it is said, once: 5 min. */
const UNDECIDED_READINGS = 20;
/* The waits before each try again after a try that got no start in; past the last, it gives up and tells the person. */
const RETRY_DELAYS_MS = [0, 60 * 1000, 2 * 60 * 1000, 5 * 60 * 1000];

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
  let readings = 0;
  function observe(reading, now, pids) {
    const out = { stopped: [], missing: [], undecided: [] };
    if (!(reading instanceof Map)) return out;
    readings += 1;
    for (const [name, v] of reading) {
      if (v !== true) continue;
      const pid = pids instanceof Map && Number.isInteger(pids.get(name)) ? pids.get(name) : null;
      const was = seen.get(name);
      /* When this supervisor was first seen. One already up at the board's first reading has an unknown start (the
         board may have come up in the middle of a change), so null: it never counts as having come back from one. */
      const pidSince = pid === null ? null : (was && was.pid === pid ? was.pidSince : (readings === 1 ? null : now));
      seen.set(name, { downs: 0, upAt: now, pid, pidSince });
      expected.delete(name);
    }
    for (const [name, s] of seen) {
      if (!reading.has(name) || reading.get(name) === false) {
        if (s.notBefore && now < s.notBefore) continue;   // a try again waits its turn (it already counts as down)
        s.downs += 1;
        if (s.downs >= STOP_READINGS) {
          out.stopped.push({ name, upAt: s.upAt, pidSince: s.pidSince, pid: s.pid, firstAt: s.firstAt, tries: s.tries, rechecks: s.rechecks });
          seen.delete(name);
        }
      }
      else if (reading.get(name) === null) {
        // decides nothing, so neither counts nor clears a count; said once when it has lasted UNDECIDED_READINGS
        s.nulls = (s.nulls || 0) + 1;
        if (s.nulls === UNDECIDED_READINGS) out.undecided.push(name);
      }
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
    retry: (stop, notBefore) => {
      if (seen.has(stop.name)) return;
      seen.set(stop.name, { downs: STOP_READINGS - 1, upAt: stop.upAt, pid: stop.pid, pidSince: stop.pidSince,
        firstAt: stop.firstAt, tries: stop.tries, rechecks: stop.rechecks, notBefore: Number.isFinite(notBefore) ? notBefore : 0 });
    },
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
    if (!cameBack) {
      return { own: false, by: 'disruption', ageMs: Number.isFinite(d.ageMs) ? d.ageMs : null,
        why: 'a Kosmos ' + (CAUSE_WORDS[d.cause] || 'restart') + ' was in progress' };
    }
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

function waitWords(ms) { return ms <= 0 ? 'at the next look' : 'in ' + (ms >= 60000 ? (ms / 60000) + ' min' : (ms / 1000) + ' s'); }
function triesWords(tries) {
  const parts = [];
  if (tries.unknown) parts.push(tries.unknown + (tries.unknown === 1 ? ' time' : ' times') + ' its task could not be read');
  if (tries.failed) parts.push(tries.failed + (tries.failed === 1 ? ' start' : ' starts') + ' failed');
  return parts.join(', ');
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
  const { stopped, missing, undecided } = t.observe(reading, seenAt, pids);
  for (const name of undecided) {
    await safe(d.log, 'agent-stopped: ' + name + ' cannot be told: its supervisor\'s process is alive but its pipe has been '
      + 'gone for ' + (UNDECIDED_READINGS * 15 / 60) + ' min; nothing done');
    done.push({ name, act: 'undecided' });
  }
  for (const name of missing) {
    const told = await safe(d.notify, name, 'stopnoticeback:' + name + ':' + seenAt);
    await safe(d.log, 'agent-stopped: ' + name + ' was started again and has not come back after ' + (COMEBACK_MS / 1000)
      + ' s; ' + toldWords(told));
    done.push({ name, act: 'not-back' });
  }
  for (const stop of stopped) {
    const name = stop.name;
    const now = d.now();
    const at = new Date(stop.firstAt || now).toISOString();   // one stop keeps one time across its tries
    let disruption = null; let task = null;
    try { disruption = await d.disruption(name); } catch { disruption = null; }
    try { task = await d.task(name); } catch (e) { task = { known: false, because: (e && e.message) || 'it threw' }; }
    const verdict = judge({ disruption, task, pidSince: stop.pidSince });
    if (verdict.own === false) {
      /* Excused only by a change in progress: looked at again once the change's window has run out, so a supervisor
         that died on its own during one is not left down blamed on Kosmos. A change that brings it back makes it read up,
         which drops the look. */
      const rechecks = stop.rechecks || 0;
      if (verdict.by === 'disruption' && rechecks < RECHECKS) {
        const left = verdict.ageMs === null ? DISRUPTION_WINDOW_MS : Math.max(0, DISRUPTION_WINDOW_MS - verdict.ageMs);
        t.retry(Object.assign({}, stop, { firstAt: stop.firstAt || now, rechecks: rechecks + 1 }), now + left + 1000);
        await safe(d.log, stopLine(name, at, verdict, '').replace(/; nothing to do$/, '; will look again when it is over'));
      } else {
        await safe(d.log, stopLine(name, at, verdict, ''));
      }
      done.push({ name, act: 'deliberate' });
      continue;
    }
    /* A try that did not get a start in (its task unreadable, or the start itself failed) is tried again after a
       growing wait (RETRY_DELAYS_MS), on its own count, never the start budget: a Task Scheduler stall must not use up
       the starts nor be reported as "started again". Past the last wait, one line that says what happened, and the phone. */
    const giveUpOrRetry = async (kind, line) => {
      const tries = { unknown: (stop.tries && stop.tries.unknown) || 0, failed: (stop.tries && stop.tries.failed) || 0 };
      tries[kind] += 1;
      const n = tries.unknown + tries.failed;
      if (n > RETRY_DELAYS_MS.length) {
        const told = await safe(d.notify, name, 'stopnoticegaveup:' + name + ':' + (stop.firstAt || now));
        await safe(d.log, line + '; gave up after ' + n + ' tries (' + triesWords(tries) + '); ' + toldWords(told));
        done.push({ name, act: kind === 'unknown' ? 'unknown-gave-up' : 'start-gave-up' });
        return;
      }
      t.retry(Object.assign({}, stop, { firstAt: stop.firstAt || now, tries }), now + RETRY_DELAYS_MS[n - 1]);
      await safe(d.log, line + '; will try again ' + waitWords(RETRY_DELAYS_MS[n - 1]));
      done.push({ name, act: kind === 'unknown' ? 'unknown' : 'start-failed' });
    };
    if (verdict.own === null) { await giveUpOrRetry('unknown', stopLine(name, at, verdict, '')); continue; }
    if (!b.allowed(name, now)) {
      const told = await safe(d.notify, name, 'stopnotice:' + name + ':' + b.firstAt(name, now));
      await safe(d.log, stopLine(name, at, verdict, 'not starting it again: it was started again ' + b.count(name, now)
        + ' times in the last ' + (WINDOW_MS / 60000) + ' min and keeps stopping; ' + toldWords(told)));
      done.push({ name, act: 'capped' });
      continue;
    }
    let r;
    try { r = await d.start(name); } catch (e) { r = { ok: false, because: (e && e.message) || 'it threw' }; }
    if (r && r.ok) {
      b.record(name, now);   // only a start that went in counts toward "keeps stopping"
      t.expect(name, d.now());   // from when the start returned: a slow schtasks does not eat the comeback window
      await safe(d.log, stopLine(name, at, verdict, 'started it again'));
      done.push({ name, act: 'started' });
    } else {
      await giveUpOrRetry('failed', stopLine(name, at, verdict, 'tried to start it again and could not: ' + ((r && r.because) || 'no reason given')));
    }
  }
  return done;
}

/* A log or notice never stops the tick; resolves to what it returned (false when it threw). */
async function safe(fn, ...args) { try { return typeof fn === 'function' ? Boolean(await fn(...args)) : false; } catch { return false; } }

module.exports = { STOP_READINGS, MAX_STARTS, WINDOW_MS, COMEBACK_MS, RETRY_DELAYS_MS, DISRUPTION_WINDOW_MS, RECHECKS, UNDECIDED_READINGS, CAUSE_WORDS, tracker, judge, budget, stopLine, tick };
