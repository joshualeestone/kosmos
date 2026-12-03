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
const DAY_MS = 24 * 60 * 60 * 1000;
/* kosmos#9737 item 8: an agent found down when the board starts is judged only after this long, so a logon start has
   brought it up first. Under Windows Fast Startup a shut down and power on resumes a hibernated kernel, so uptime counts
   from the last FULL boot (a Restart is a full boot and resets it), and every record can read as written "after this
   boot"; a wall clock stepped back after the boot can do the same. The logon start brings those up within this grace,
   and an up reading drops the watch. Only one nothing will start (a board restart: no logon) is still down when it ends. */
const FOUND_GRACE_MS = 5 * 60 * 1000;
/* The waits before each try again after a try that got no start in; past the last, it gives up and tells the person. */
const RETRY_DELAYS_MS = [0, 60 * 1000, 2 * 60 * 1000, 5 * 60 * 1000];

/* The causes disruption.js records, in words a person reads. An unknown one reads as a restart, as disruption.js does. */
const CAUSE_WORDS = { restart: 'restart', model: 'model change', provider: 'provider change', account: 'account change', instructions: 'instructions change' };

/* A tracker over successive readings. `observe(reading, now, pids, written, bootMs)` takes a Map (name -> true | false | null) and,
   optionally, a Map name -> supervisor pid for the names read up. It returns { stopped: [{ name, upAt, pidSince, found, ... }],
   missing, undecided }: the names that stopped at this reading (upAt: when last seen up; pidSince: when the supervisor last
   seen up was first seen, null when no pid was known), and the names started again (`expect`) that have not come back
   by their deadline. A reading that is not a Map is skipped entirely (a failed read must never count toward a stop). */
function tracker() {
  const seen = new Map();      // name -> { downs, upAt, pid, pidSince, downAt, firstAt, tries, rechecks, notBefore, found }
  const expected = new Map();  // name -> { deadline (ms), nulls }
  /* name -> the last reading that DECIDED it was not up (dead or gone). An up after one is an arrival we saw, and that
     reading is the earliest it can have arrived (round 7: never the reading that first saw it, up to a tick later). */
  const wentDown = new Map();
  const goneSince = new Map();  // name -> first reading of its current absence (to forget a removed agent after a day)
  let failedLooks = 0;
  let looked = false;   // kosmos#9737 item 8: whether a reading has been taken yet
  /* `written` (optional): name -> when its record was written (ms); `bootMs`: when this machine booted (ms). Both are
     read only at the first reading (kosmos#9737 item 8). */
  function observe(reading, now, pids, written, bootMs) {
    const out = { stopped: [], missing: [], undecided: [] };
    if (!(reading instanceof Map)) return out;
    /* kosmos#9737 item 8: a board restart (an update, the watchdog, a crash) runs no logon trigger, so an agent whose
       supervisor died before it is never noticed. At the first reading, a dead record WRITTEN AFTER THIS MACHINE BOOTED
       is watched as if just seen up (found: true): its supervisor ran this boot and is gone, and no logon start is coming
       for it. A record older than the boot is left to the logon trigger, so a reboot starts nobody (round 8). */
    if (!looked && written instanceof Map && Number.isFinite(bootMs)) {
      for (const [name, v] of reading) {
        const at = written.get(name);
        if (v === false && Number.isFinite(at) && at > bootMs && !seen.has(name)) {
          seen.set(name, { downs: 0, upAt: at, pid: null, pidSince: null, found: true, downAt: now, notBefore: now + FOUND_GRACE_MS });
        }
      }
    }
    looked = true;
    for (const [name, v] of reading) {
      if (v !== true) continue;
      const pid = pids instanceof Map && Number.isInteger(pids.get(name)) ? pids.get(name) : null;
      const was = seen.get(name);
      /* When this supervisor arrived, known only when we SAW it arrive: after a reading that decided the name was not up,
         or in place of another supervisor we had seen. Anything else (up at the board's first reading, or first read up
         after only undecided readings) has an unknown start, null: it never counts as having come back from a change. */
      const arrivedBy = wentDown.has(name) ? wentDown.get(name) : (was && was.pid !== null && was.pid !== pid ? was.upAt : null);
      const pidSince = pid === null ? null : (was && was.pid === pid ? was.pidSince : arrivedBy);
      seen.set(name, { downs: 0, upAt: now, pid, pidSince });
      wentDown.delete(name);
      expected.delete(name);
    }
    for (const [name, s] of seen) {
      if (!reading.has(name) || reading.get(name) === false) {
        wentDown.set(name, now);   // dead or gone while watched (a clean stop removes the record: gone, never dead)
        s.nulls = 0;          // "in a row" means in a row
        if (s.notBefore && now < s.notBefore) continue;   // a try again waits its turn (it already counts as down)
        s.downs += 1;
        if (s.downs === 1 && !s.downAt) s.downAt = now;   // the first reading that found it down: when it stopped
        if (s.downs >= STOP_READINGS) {
          out.stopped.push({ name, upAt: s.upAt, pidSince: s.pidSince, pid: s.pid, downAt: s.downAt, firstAt: s.firstAt, tries: s.tries, rechecks: s.rechecks, found: s.found === true });
          seen.delete(name);
        }
      }
      else if (reading.get(name) === null) {
        // decides nothing, so neither counts nor clears a count; said once when it has lasted UNDECIDED_READINGS
        if (s.notBefore && now < s.notBefore) continue;   // kosmos#9737 item 11: a stop waiting its turn is not "unreadable"
        s.nulls = (s.nulls || 0) + 1;
        if (s.nulls === UNDECIDED_READINGS) out.undecided.push(name);
      }
    }
    // a dead record for a name not watched (read dead before ever up, or after its stop): its next up is an arrival
    for (const [name, v] of reading) {
      if (v !== false || seen.has(name)) continue;
      wentDown.set(name, now);
      /* Not a stop: a dead record at the board's first reading is, after a reboot, every agent whose logon start has not
         run yet (round 8 measured the fleet being started by the board and called "on its own"). The logon trigger
         owns an agent down when the board starts (round 4 W3). */
    }
    // still not up (gone, or dead again): its arrival, when it comes, is no earlier than this reading. A name gone for a
    // day (a removed agent) is forgotten, so this holds only names that can still come back.
    for (const [name, at] of wentDown) {
      if (reading.get(name) === false) wentDown.set(name, now);
      else if (!reading.has(name)) { if (now - (goneSince.get(name) || (goneSince.set(name, now), now)) > DAY_MS) { wentDown.delete(name); goneSince.delete(name); } else wentDown.set(name, now); }
      else if (reading.get(name) === null && now - at > DAY_MS) wentDown.delete(name);
      if (reading.has(name)) goneSince.delete(name);
    }
    for (const [name, e] of expected) {
      /* An undecided reading holds the deadline (its pipe may just be busy), for at most UNDECIDED_READINGS of them. */
      if (reading.get(name) === null && ++e.nulls < UNDECIDED_READINGS) continue;
      if (now >= e.deadline) { out.missing.push({ name, startedAt: e.startedAt, firstAt: e.firstAt, found: e.found === true }); expected.delete(name); }   // UNDECIDED_READINGS (5 min) is past it
    }
    return out;
  }
  return {
    observe,
    looked: () => looked,   // whether a reading has been taken (the record write times are wanted only before it)
    /* `now` is when the start returned; `firstAt` the stop's own time, kept if it has to be judged again. */
    expect: (name, now, firstAt, found) => { expected.set(name, { deadline: now + COMEBACK_MS, nulls: 0, startedAt: now, firstAt: Number.isFinite(firstAt) ? firstAt : now, found: found === true }); },
    /* A look that failed (the folder unreadable): returns how many in a row; a good look resets it. */
    lookFailed: () => (failedLooks += 1),
    lookOk: () => { failedLooks = 0; },
    /* Put a stop back to be judged again at the next reading that still finds it down (a reading we could not judge,
       or a start that failed). Its last-up facts are kept, so the next judgement sees what this one saw. */
    retry: (stop, notBefore) => {
      if (seen.has(stop.name)) return;
      seen.set(stop.name, { downs: STOP_READINGS - 1, upAt: stop.upAt, pid: stop.pid, pidSince: stop.pidSince,
        downAt: stop.downAt, firstAt: stop.firstAt, tries: stop.tries, rechecks: stop.rechecks, found: stop.found === true,
        notBefore: Number.isFinite(notBefore) ? notBefore : 0 });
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
  const t = f.task;
  /* kosmos#9737 item 9: a task switched off during a change says so, rather than "a Kosmos restart was in progress" (a
     pause for a world switch switches the task off AND records a restart), but keeps the change's second look: a Kosmos
     restart switches the task off for a moment too, and a supervisor that died during one must not be left down as
     "switched off" (review 1). A task read as gone while a change is on file is left to the change as before (review 6):
     the task is read with no world id, so during a world switch another world's agent reads gone without being removed
     (item 5). With no change on file, gone answers at once. */
  const gone = !!(t && t.known === true && t.registered !== true);
  if (gone && !(d && typeof d === 'object')) return { own: false, why: 'its task is gone (the agent was removed)' };
  const off = !!(t && t.known === true && t.enabled !== true);
  if (d && typeof d === 'object') {
    const began = Date.parse(d.startedAt);
    /* A change it already came back from: the supervisor last seen up was first seen after the change began, so it is
       the new one. No pid, or a record with no readable start, is taken as current (the safe side: do nothing). */
    const cameBack = Number.isFinite(began) && Number.isFinite(f.pidSince) && f.pidSince > began;
    if (!cameBack) {
      return { own: false, by: 'disruption', ageMs: Number.isFinite(d.ageMs) ? d.ageMs : null,
        why: off && !gone ? 'its task is switched off (it was stopped or paused) during a Kosmos ' + (CAUSE_WORDS[d.cause] || 'restart')
          : 'a Kosmos ' + (CAUSE_WORDS[d.cause] || 'restart') + (d.failed === true ? ' that failed' : '') + ' was in progress' };
    }
  }
  const already = !!(d && typeof d === 'object');   // a change on file it had already come back from
  if (!t || t.known !== true) {
    return { own: null, why: 'we could not read its task' + (t && t.because ? ' (' + t.because + ')' : '') };
  }
  if (gone) return { own: false, why: 'its task is gone (the agent was removed)' };
  if (off) return { own: false, why: 'its task is switched off (it was stopped or paused)' };
  return already ? { own: true, already: true } : { own: true };
}

/* How long a change on file still excuses a stop, from judge's verdict. */
function windowLeft(verdict) {
  return verdict.ageMs === null ? DISRUPTION_WINDOW_MS : Math.max(0, DISRUPTION_WINDOW_MS - verdict.ageMs);
}

/* The start budget: per name, the times of its automatic starts inside WINDOW_MS. */
function budget() {
  const starts = new Map();
  function recent(name, now) {
    const kept = (starts.get(name) || []).filter((t) => now - t < WINDOW_MS);
    if (kept.length) starts.set(name, kept); else starts.delete(name);
    /* kosmos#9737 item 14: a start dated after now (the clock stepped back) is not counted, but is kept, so a clock that
       steps forward again counts it once more. */
    return kept.filter((t) => t <= now);
  }
  return {
    allowed: (name, now) => recent(name, now).length < MAX_STARTS,
    record: (name, now) => { recent(name, now); const k = starts.get(name) || []; k.push(now); starts.set(name, k); },
    count: (name, now) => recent(name, now).length,
    firstAt: (name, now) => { const k = recent(name, now); return k.length ? k[0] : null; },
  };
}

/* The board.log line for a stop, one sentence a person can read. */
function stopLine(name, atISO, verdict, action, rechecked, found) {
  // kosmos#9737 item 8: one found down at the board's first reading has no known stop time, only when we found it.
  const head = found ? 'agent-stopped: ' + name + ' was found down when the board started (' + atISO + ')' : 'agent-stopped: ' + name + ' stopped at ' + atISO;
  if (verdict.own === false) return head + ' because ' + verdict.why + '; nothing to do';
  if (verdict.own === null) return head + ' and ' + verdict.why + ', so we did not start it again';
  if (rechecked) return head + ' on its own (the Kosmos change on file then is over, and it is still down); ' + action;
  if (verdict.already) return head + ' on its own (the Kosmos change on file had already brought it back); ' + action;
  return head + ' on its own (its supervisor is gone and no Kosmos stop or restart was in progress); ' + action;
}

function waitWords(ms) { return ms <= 0 ? 'at the next look' : 'in ' + (ms >= 60000 ? (ms / 60000) + ' min' : (ms / 1000) + ' s'); }
function triesWords(tries) {
  const parts = [];
  if (tries.unknown) parts.push(tries.unknown + (tries.unknown === 1 ? ' time' : ' times') + ' its task could not be read');
  if (tries.failed) parts.push(tries.failed + (tries.failed === 1 ? ' start' : ' starts') + ' failed');
  return parts.join(', ');
}
function toldWords(told) {
  return told ? 'sent the phone notice' : 'the phone notice was not sent (phone notices are off or not set up, or one for this agent went in the last 5 min)';
}

/* One tick. Every dependency is passed in (any may return a promise), so the board wires the real ones and the tests
   fake them:
     read(pids, written)  -> Map name -> true | false | null (win32presence.presenceByName({ detail: true, pids, written })),
                             filling `pids` with each up name's supervisor pid and `written` with when each record was
                             written; a throw skips the tick
     bootMs               -> when this machine booted (ms), for the first reading (kosmos#9737 item 8); optional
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
  const written = t.looked() ? null : new Map();   // kosmos#9737 item 8: when each record was written, read at the first reading only
  try { reading = await d.read(pids, written); } catch (e) {
    /* Said once when looks keep failing, never every tick; a good look resets it. */
    if (t.lookFailed() === UNDECIDED_READINGS) {
      await safe(d.log, 'agent-stopped: could not read the agents\' presence for ' + UNDECIDED_READINGS + ' readings in a row ('
        + ((e && e.message) || 'no reason given') + '); no stop can be noticed until it can');
      done.push({ name: null, act: 'look-failed' });
    }
    return done;
  }
  t.lookOk();
  const seenAt = d.now();
  const { stopped, missing, undecided } = t.observe(reading, seenAt, pids, written, d.bootMs);
  const tickMs = Number.isFinite(d.tickMs) ? d.tickMs : 15 * 1000;
  const lookWords = (n) => n + ' readings in a row (about ' + Math.round(n * tickMs / 60000) + ' min)';
  for (const name of undecided) {
    /* Most likely a dead supervisor whose pid another process now has: the incident's own class, so the person is told
       unless its task says a person or Kosmos stopped it. Nothing is started: a live pid may be a hung supervisor. */
    let task = null;
    try { task = await d.task(name); } catch { task = null; }
    if (task && task.known === true && (task.registered !== true || task.enabled !== true)) {
      await safe(d.log, 'agent-stopped: ' + name + ' could not be read for ' + lookWords(UNDECIDED_READINGS)
        + ', and its task is ' + (task.registered !== true ? 'gone' : 'switched off') + '; nothing to do');
      done.push({ name, act: 'undecided-deliberate' });
      continue;
    }
    const told = await safe(d.notify, name, 'stopnoticeundecided:' + name + ':' + seenAt);
    await safe(d.log, 'agent-stopped: ' + name + ' could not be read for ' + lookWords(UNDECIDED_READINGS)
      + ' (its record is unreadable, or its process is alive with no pipe); not started; ' + toldWords(told));
    done.push({ name, act: 'undecided' });
  }
  for (const miss of missing) {
    const name = miss.name;
    /* Not back: unless a person or Kosmos stopped or changed it since our start (then it is theirs, said, not told). A
       change that began BEFORE our start is one it had come back from (round 7): it excuses nothing. */
    let disruption = null; let task = null;
    try { disruption = await d.disruption(name); } catch { disruption = null; }
    try { task = await d.task(name); } catch { task = null; }
    const verdict = judge({ disruption, task, pidSince: Number.isFinite(miss.startedAt) ? miss.startedAt : null });
    if (verdict.own === false) {
      if (verdict.by === 'disruption') {
        /* A change began after our start: looked at again when it is over, the same way as a stop it excused. */
        t.retry({ name, upAt: null, pid: null, pidSince: null, firstAt: miss.firstAt, rechecks: 1, found: miss.found }, seenAt + windowLeft(verdict) + 1000);
        await safe(d.log, 'agent-stopped: ' + name + ' was started again and is not back, because ' + verdict.why
          + '; will look again when it is over');
      } else {
        await safe(d.log, 'agent-stopped: ' + name + ' was started again and is not back, because ' + verdict.why + '; nothing to do');
      }
      done.push({ name, act: 'not-back-deliberate' });
      continue;
    }
    const told = await safe(d.notify, name, 'stopnoticeback:' + name + ':' + seenAt);
    const after = Number.isFinite(miss.startedAt) ? Math.round((seenAt - miss.startedAt) / 1000) : COMEBACK_MS / 1000;
    await safe(d.log, 'agent-stopped: ' + name + ' was started again and has not come back after ' + after
      + ' s; ' + toldWords(told));
    done.push({ name, act: 'not-back' });
  }
  for (const stop of stopped) {
    const name = stop.name;
    const now = d.now();
    const firstAt = stop.firstAt || stop.downAt || now;
    const at = new Date(firstAt).toISOString();   // when it was first found down; one stop keeps one time across its tries
    let disruption = null; let task = null;
    try { disruption = await d.disruption(name); } catch { disruption = null; }
    try { task = await d.task(name); } catch (e) { task = { known: false, because: (e && e.message) || 'it threw' }; }
    const verdict = judge({ disruption, task, pidSince: stop.pidSince });
    const line = (action, rechecked) => stopLine(name, at, verdict, action, rechecked, stop.found === true);
    if (verdict.own === false) {
      /* Excused only by a change in progress: looked at again once the change's window has run out, so a supervisor
         that died on its own during one is not left down blamed on Kosmos. A change that brings it back makes it read up,
         which drops the look. */
      const rechecks = stop.rechecks || 0;
      if (verdict.by === 'disruption' && rechecks < RECHECKS) {
        t.retry(Object.assign({}, stop, { firstAt: firstAt, rechecks: rechecks + 1 }), now + windowLeft(verdict) + 1000);
        await safe(d.log, line('').replace(/; nothing to do$/, '; will look again when it is over'));
      } else if (verdict.by === 'disruption') {
        /* Changes kept coming at every look: we cannot tell whether it is down on its own, so the person is told. */
        const told = await safe(d.notify, name, 'stopnoticechanges:' + name + ':' + firstAt);
        await safe(d.log, line('').replace(/; nothing to do$/, '; it is still down after '
          + (RECHECKS + 1) + ' looks with a Kosmos change on file each time; not started; ' + toldWords(told)));
        done.push({ name, act: 'changes-gave-up' });
        continue;
      } else if (!stop.found || stop.rechecks > 0 || (stop.tries && (stop.tries.unknown || stop.tries.failed))) {
        /* One found down at the board's start whose task is off or gone was stopped on purpose (under Fast Startup a pause
           made before the last shutdown reads as written this boot): nothing to say, it is not an incident. Unless a line
           already said we would look or try again (a change on file, an unreadable task, a failed start): then the
           answer is said too (reviews 4 and 7). */
        await safe(d.log, line(''));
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
        const told = await safe(d.notify, name, 'stopnoticegaveup:' + name + ':' + (firstAt));
        await safe(d.log, line + '; gave up after ' + n + ' tries (' + triesWords(tries) + '); ' + toldWords(told));
        done.push({ name, act: kind === 'unknown' ? 'unknown-gave-up' : 'start-gave-up' });
        return;
      }
      t.retry(Object.assign({}, stop, { firstAt: firstAt, tries }), now + RETRY_DELAYS_MS[n - 1]);
      await safe(d.log, line + '; will try again ' + waitWords(RETRY_DELAYS_MS[n - 1]));
      done.push({ name, act: kind === 'unknown' ? 'unknown' : 'start-failed' });
    };
    if (verdict.own === null) { await giveUpOrRetry('unknown', line('')); continue; }
    if (!b.allowed(name, now)) {
      const told = await safe(d.notify, name, 'stopnotice:' + name + ':' + b.firstAt(name, now) + ':' + firstAt);   // one notice per capped stop
      await safe(d.log, line('not starting it again: it was started again ' + b.count(name, now)
        + ' times in the last ' + (WINDOW_MS / 60000) + ' min and keeps stopping; ' + toldWords(told), stop.rechecks > 0));
      done.push({ name, act: 'capped' });
      continue;
    }
    let r;
    try { r = await d.start(name); } catch (e) { r = { ok: false, because: (e && e.message) || 'it threw' }; }
    if (r && r.ok) {
      b.record(name, now);   // only a start that went in counts toward "keeps stopping"
      t.expect(name, d.now(), firstAt, stop.found === true);   // from when the start returned: a slow schtasks does not eat the comeback window
      await safe(d.log, line('started it again', stop.rechecks > 0));
      done.push({ name, act: 'started' });
    } else {
      await giveUpOrRetry('failed', line('tried to start it again and could not: ' + ((r && r.because) || 'no reason given')));
    }
  }
  return done;
}

/* kosmos#9737 item 1: the board's real dependencies for tick(), built from the modules it is handed, so a test can run
   the wiring with fakes rather than match server.js's text. `m`: { presence, disruption, job, phonenotify, needsyouack,
   log, now, tickMs, bootMs }. The phone's needs_you carries stopped: true; it is remembered for the person's "opened"
   only when it was handed on (as the stuck-terminal notice, kosmos#8024). */
function boardDeps(m) {
  /* Review 2: a module missing a function would fail on every tick, caught and read as "no change on file" or "not sent";
     refused here instead, so the board says the notice could not start. */
  const need = [['presence', 'presenceByName'], ['disruption', 'active'], ['job', 'taskEnabledAsync'], ['job', 'startAsync'],
    ['phonenotify', 'happened'], ['needsyouack', 'remember']];
  for (const [mod, fn] of need) {
    if (!m || !m[mod] || typeof m[mod][fn] !== 'function') throw new Error('stopnotice.boardDeps: ' + mod + '.' + fn + ' is not a function');
  }
  if (typeof m.log !== 'function') throw new Error('stopnotice.boardDeps: log is not a function');
  return {
    read: (pids, written) => m.presence.presenceByName({ detail: true, pids, written }),   // throws on a failed look: the tick skips
    disruption: (name) => m.disruption.active(name),
    task: (name) => m.job.taskEnabledAsync(name),   // off the board's thread (kosmos#9403)
    start: (name) => m.job.startAsync(name),
    log: m.log,
    notify: (name, id) => {
      const sent = m.phonenotify.happened({ kind: 'needs_you', stopped: true, id, agent: name, session: name, project: null });
      if (sent) m.needsyouack.remember(name, id);
      return sent;
    },
    now: typeof m.now === 'function' ? m.now : () => Date.now(),
    tickMs: m.tickMs,
    bootMs: m.bootMs,
  };
}

/* A log or notice never stops the tick; resolves to what it returned (false when it threw). */
async function safe(fn, ...args) { try { return typeof fn === 'function' ? Boolean(await fn(...args)) : false; } catch { return false; } }

module.exports = { STOP_READINGS, MAX_STARTS, WINDOW_MS, COMEBACK_MS, RETRY_DELAYS_MS, DISRUPTION_WINDOW_MS, RECHECKS, UNDECIDED_READINGS, FOUND_GRACE_MS, CAUSE_WORDS, tracker, judge, budget, stopLine, tick, boardDeps };
