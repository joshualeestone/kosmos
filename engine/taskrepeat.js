'use strict';
/**
 * kosmos#4787: a task that REPEATS. A recurring job (a monitor every hour, a report every morning) is an ordinary open
 * task owned by the agent that runs it, so the board shows who does it, when it last ran and when it runs next, instead
 * of the job living outside the task list and the work looking ownerless.
 *
 * The rule, in this computer's local time (the board and the person are on it):
 *   { every: 'hour', minute: 0-59 }                  every hour at :MM
 *   { every: 'day',  at: 'HH:MM' }                   every day at HH:MM
 *   { every: 'day',  at: ['HH:MM', ...] }            kosmos#5752: every day at each time (2 to 24, sorted; one time is
 *                                                    stored as the string above, so older rules read as they always did)
 *   { every: 'week', day: 0-6 (Sunday 0), at: 'HH:MM' } every week on that day at HH:MM
 *   { every: 'minutes', n: 15-720 }                  kosmos#6893: every n minutes, on the multiples of n from local
 *                                                    midnight (n divides the day: 15, 30, 45, 90, 120...), so the
 *                                                    slots are the same every day and a person can say when they fall
 * Kosmos does not START the job (the person's own scheduler or the agent's loop does); the agent reports each run
 * (`kosmos task ran`), and the next run is worked out from the rule, never stored, so a changed rule never leaves a
 * stale "next". Pure functions only: the writes are tasks.setRepeat / tasks.recordRun.
 */

const EVERY = ['hour', 'day', 'week', 'minutes'];
/* kosmos#6893: the shortest interval. Review 3: every run is a row in the task's history, which keeps them all, so a
   5-minute task would write 288 a day; 15 is 96, four times the busiest rule before this (hourly). */
const N_MIN = 15;
const N_MAX = 720;    // the longest; past half a day, a daily task with times says it better
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const AT_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const NOTE_MAX = 500;   // a run's note: one line about what this run found, not the result itself
const TIMES_MAX = 24;   // kosmos#5752: a daily task's times of day; more than hourly is an hourly task

/* The rule as given (CLI or screen), checked whole: a sentence for what is wrong, or null. */
function repeatProblem(r) {
  if (r === null || r === undefined) return null;   // clearing
  if (typeof r !== 'object' || Array.isArray(r)) return 'a repeat has to say how often: every so many minutes, every hour, day or week';
  if (!EVERY.includes(r.every)) return 'a task can repeat every so many minutes, every hour, every day or every week';
  if (r.every === 'minutes') {
    if (!(Number.isInteger(r.n) && r.n >= N_MIN && r.n <= N_MAX && 1440 % r.n === 0)) {
      return 'say the minutes as a number from ' + N_MIN + ' to ' + N_MAX + ' that divides the day evenly (12 hours at most), for example 15, 20, 30, 45 or 90';
    }
    if (r.at !== undefined || r.day !== undefined || r.minute !== undefined) return 'a task every so many minutes takes only the number of minutes';
    return null;
  }
  if (r.every === 'hour') {
    if (r.minute !== undefined && !(Number.isInteger(r.minute) && r.minute >= 0 && r.minute <= 59)) return 'the minute past the hour has to be 0 to 59';
    if (r.at !== undefined || r.day !== undefined) return 'an hourly task takes only the minute past the hour';
    return null;
  }
  /* kosmos#5752: a daily task can run at several times a day, given as a list. A weekly task takes one time. */
  if (r.every === 'day' && Array.isArray(r.at)) {
    if (r.at.length === 0) return 'say the time as HH:MM on a 24-hour clock, for example 09:00';
    if (r.at.length > TIMES_MAX) return 'a daily task can run at most ' + TIMES_MAX + ' times a day';
    if (!r.at.every((a) => typeof a === 'string' && AT_RE.test(a))) return 'say each time as HH:MM on a 24-hour clock, for example 09:00,21:00';
    if (new Set(r.at).size !== r.at.length) return 'say each time of day once';
  } else if (Array.isArray(r.at)) {
    return 'a weekly task runs at one time on its day';
  } else if (typeof r.at !== 'string' || !AT_RE.test(r.at)) return 'say the time as HH:MM on a 24-hour clock, for example 09:00';
  if (r.every === 'day') {
    if (r.day !== undefined || r.minute !== undefined) return 'a daily task takes only the time';
    return null;
  }
  if (!(Number.isInteger(r.day) && r.day >= 0 && r.day <= 6)) return 'a weekly task needs the day of the week';
  if (r.minute !== undefined) return 'a weekly task takes the day and the time';
  return null;
}

/* Only the fields the rule uses, so a stored rule never carries junk from a caller. */
function normalise(r) {
  if (r === null || r === undefined) return null;
  if (r.every === 'hour') return { every: 'hour', minute: r.minute === undefined ? 0 : r.minute };
  // Review 1: every 60 minutes IS hourly, stored as the hourly rule so switching between the two words is no change.
  if (r.every === 'minutes') return r.n === 60 ? { every: 'hour', minute: 0 } : { every: 'minutes', n: r.n };
  if (r.every === 'day') {
    /* kosmos#5752: one time stays a string, so every rule stored before lists existed reads exactly as it did; two or
       more are kept sorted, so the same times in another order are the same rule (setRepeat compares them). */
    if (!Array.isArray(r.at)) return { every: 'day', at: r.at };
    const times = [...r.at].sort();
    return { every: 'day', at: times.length === 1 ? times[0] : times };
  }
  return { every: 'week', day: r.day, at: r.at };
}

function hm(at) { const m = AT_RE.exec(at); return [Number(m[1]), Number(m[2])]; }
/* kosmos#5752: the rule's times of day, as a list (one for a weekly or single-time daily rule). */
function timesOf(r) { return Array.isArray(r.at) ? r.at : [r.at]; }

/* The first scheduled time strictly after `ms`, in local time (a Date number), or null for no rule. A daylight-saving
   jump is taken as the clock gives it: a 02:30 rule on the night 02:00 is skipped lands at 03:30, as local time does. */
function nextAfter(rule, ms) {
  const r = normalise(rule);
  if (!r || repeatProblem(r)) return null;
  const from = new Date(ms);
  const y = from.getFullYear(), mo = from.getMonth(), d = from.getDate();
  /* kosmos#6893: each slot built from (day, 0:00 + k*n minutes), as the other rules build theirs, so a DST day takes its
     slots as the clock gives them. Today, then tomorrow (whose 0:00 is the first slot past today's last). */
  if (r.every === 'minutes') {
    /* Review 1: today's walk starts a slot before the current time, not at midnight: missedRuns and the latest-slot walk
       call this in loops, for every task on every read. */
    const k0 = Math.max(0, Math.floor((from.getHours() * 60 + from.getMinutes()) / r.n) - 1);
    for (let n = 0; n <= 1; n += 1) {
      for (let k = n === 0 ? k0 : 0; k * r.n < 1440; k += 1) {
        const slot = new Date(y, mo, d + n, 0, k * r.n, 0, 0);
        /* Review 3: a time the spring change skips is not moved onto the clock (02:15 would become 03:15, off the
           grid, and crowd the real 03:00 slot): it is dropped, as a person's scheduler would skip it. */
        if (slot.getHours() * 60 + slot.getMinutes() !== k * r.n) continue;
        const t = slot.getTime();
        if (t > ms) return t;
      }
    }
    return null;
  }
  if (r.every === 'hour') {
    // Hour by hour from this hour's slot, each built from its own parts, so the clock's own rules decide a DST hour.
    for (let k = 0; k <= 26; k += 1) {
      const t = new Date(y, mo, d, from.getHours() + k, r.minute, 0, 0).getTime();
      if (t > ms) return t;
    }
    return null;
  }
  const hms = timesOf(r).map(hm);
  /* #4787 review 1: each candidate day is built ONCE from (year, month, day + n, h, m). Moving a built Date by setDate
     kept a spring-forward shift (02:30 that night became 03:30) on every later day. */
  /* kosmos#5752: the earliest candidate after `ms` across the day's times, not the first in list order: a DST jump can
     move one time past a later one (02:30 lands at 03:30, after a 03:00 slot). */
  for (let n = 0; n <= 8; n += 1) {
    let best = null;
    for (const [h, m] of hms) {
      const t = new Date(y, mo, d + n, h, m, 0, 0);
      if (r.every === 'week' && t.getDay() !== r.day) continue;
      if (t.getTime() > ms && (best === null || t.getTime() < best)) best = t.getTime();
    }
    if (best !== null) return best;
  }
  return null;
}

function clock(h, m) {
  const ampm = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? h12 + ampm : h12 + ':' + String(m).padStart(2, '0') + ampm;
}

/* The rule in words, for the row and the task page: "every hour at :15", "every day at 9am", "every Monday at 9:30am". */
function describe(rule) {
  const r = normalise(rule);
  if (!r || repeatProblem(r)) return '';
  if (r.every === 'hour') return 'every hour' + (r.minute ? ' at :' + String(r.minute).padStart(2, '0') : '');
  if (r.every === 'minutes') return r.n % 60 === 0 && r.n > 60 ? 'every ' + (r.n / 60) + ' hours' : 'every ' + r.n + ' minutes';
  const said = timesOf(r).map((a) => clock(...hm(a)));
  const list = said.length === 1 ? said[0] : said.slice(0, -1).join(', ') + ' and ' + said[said.length - 1];
  return (r.every === 'day' ? 'every day' : 'every ' + DAY_NAMES[r.day]) + ' at ' + list;
}

/* kosmos#5836: a run's READING (`kosmos task ran --value`) and what the person was told (`kosmos task told`). Text the
   agent phrases: compared exactly, whitespace runs aside, so "2 errors" and "3 errors" differ. One line, at most VALUE_MAX. */
const VALUE_MAX = 500;
function valueProblem(v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') return 'a reading has to be text';
  if (!v.replace(/\s+/g, ' ').trim()) return 'say what the reading is';
  if (v.length > VALUE_MAX) return 'a reading is at most ' + VALUE_MAX + ' characters; this one was ' + v.length;   // kosmos#10148
  return null;
}
function normValue(v) { return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''; }

/* A run's note, checked: trimmed, one line, at most NOTE_MAX characters. */
function noteProblem(note) {
  if (note === undefined || note === null || note === '') return null;
  if (typeof note !== 'string') return 'a run note has to be text';
  if (note.length > NOTE_MAX) return 'a run note is at most ' + NOTE_MAX + ' characters; this one was ' + note.length;   // kosmos#10148
  return null;
}

/* kosmos#5752: --at as given: one time stays as it is; times split on commas or spaces become a list (a trailing comma
   leaves an empty entry, which is refused rather than dropped). */
function timesWords(at) {
  if (typeof at !== 'string') return at;
  const s = at.trim();
  return /[,\s]/.test(s) ? s.split(/\s*,\s*|\s+/) : at;
}
/* CLI words to a rule: ('day', { at: '09:00' }), ('week', { on: 'mon', at: '09:30' }), ('hour', { at: ':15' }). */
function fromWords(every, opts = {}) {
  const e = String(every || '').toLowerCase().replace(/ly$/, '').replace(/^dai$/, 'day');   // hourly/daily/weekly too
  /* kosmos#6893: "30m", "30min", "45 minutes", "2h" (the CLIs' word), or every 'minutes' with the number as --at (the
     screen). Anything else in that shape is passed on as a rule the board refuses with the minutes sentence. */
  const short = /^(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours)$/.exec(String(every || '').trim().toLowerCase());
  /* Review 1: a time or a day sent with the word is kept, so the board refuses it ("takes only the number of minutes")
     instead of dropping it without a word. */
  if (short) {
    return { every: 'minutes', n: Number(short[1]) * (/^h/.test(short[2]) ? 60 : 1),
      ...(opts.at === undefined ? {} : { at: opts.at }), ...(opts.on === undefined || opts.on === '' ? {} : { day: opts.on }) };
  }
  if (e === 'minute' || e === 'minutes') {
    const n = opts.at === undefined ? NaN : String(opts.at).trim();
    return { every: 'minutes', n: /^\d{1,4}$/.test(n) ? Number(n) : NaN, ...(opts.on === undefined || opts.on === '' ? {} : { day: opts.on }) };
  }
  if (e === 'hour') {
    const at = opts.at === undefined ? undefined : String(opts.at).replace(/^:/, '');
    return { every: 'hour', ...(at === undefined ? {} : { minute: /^\d{1,2}$/.test(at) ? Number(at) : NaN }) };
  }
  /* kosmos#5752: --at 09:00,21:00 (or "09:00 21:00") is two times a day. One time stays a string. A weekly task given
     several is passed on as a list too, so it is refused with the weekly sentence rather than the bad-time one. */
  const at = timesWords(opts.at);
  if (e === 'day') return { every: 'day', at };
  if (e === 'week') {
    const on = String(opts.on || '').toLowerCase().slice(0, 3);
    const day = DAY_NAMES.findIndex((n) => n.toLowerCase().startsWith(on) && on.length === 3);
    return { every: 'week', day: day === -1 ? undefined : day, at };
  }
  return { every: e };
}

/* #4787 review 1: the next run as the line says it ("today at 9am", "tomorrow at 9am", "Monday at 9:30am", or a date),
   made on the board in the board's own time, beside the rule's words, so one line never mixes two time zones (a Kosmos+
   view from another computer would otherwise read the next run in its own). `now` is passed in. */
function whenWords(ms, now = Date.now()) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const time = clock(d.getHours(), d.getMinutes());
  const day0 = (x) => { const z = new Date(x); return new Date(z.getFullYear(), z.getMonth(), z.getDate()).getTime(); };
  const days = Math.round((day0(ms) - day0(now)) / 86400000);
  if (days === 0) return 'today at ' + time;
  if (days === 1) return 'tomorrow at ' + time;
  if (days > 1 && days < 7) return DAY_NAMES[d.getDay()] + ' at ' + time;
  /* slice 2: a missed slot is in the past: "yesterday at 9am", or "last Monday at 9am" within the last week (review 5:
     a bare weekday read the same as a weekly task's next run, "Next Monday at 9am"). */
  if (days === -1) return 'yesterday at ' + time;
  if (days < -1 && days > -7) return 'last ' + DAY_NAMES[d.getDay()] + ' at ' + time;
  return MONTHS[d.getMonth()] + ' ' + d.getDate() + ' at ' + time;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* #4787 review 1: a repeating task between runs holds no work: its owner is not idle-with-open-work while it waits for
   the next scheduled time. Due again (so open work, nudged and counted) once a scheduled time after its last run (or,
   with no run yet, after it was made) has passed. A task that does not repeat is never waiting. */
const RUN_GRACE_MS = 10 * 60 * 1000;
/* kosmos#7413 (an outside user's report: a run at 06:15 for a 06:45 slot was taken as not done, and the agent nagged):
   for slots at least two hours apart the nudge uses the same early window as the missed line (earlyWindowFor: up to 2
   hours since kosmos#12130), so the two never disagree about whether a run answered its slot (review 1: with two daily times the nudge's
   gap/30 was 24 minutes and still nagged). Closer slots keep the small share of the gap, so an hourly job keeps its 2
   minutes and a late 09:55 run still leaves 10:00 due (review 3 of #4787). */
const EARLY_NUDGE_FROM_GAP_MS = 2 * 60 * 60 * 1000;
function graceFor(rule) {
  const gap = gapOf(rule);
  if (gap >= EARLY_NUDGE_FROM_GAP_MS) return earlyWindowFor(rule);
  return Math.min(RUN_GRACE_MS, Math.floor(gap / 30));
}
/* The scheduled slot this task is due for next: the first slot after its last run (or after the rule was set), or null
   when there is no time to measure from (no rule, no stamp, or a run stamped in the future). Shared by
   waitingForNextRun, missedRuns and recordRun's late mark, so the three can never disagree about which slot is due. */
function dueSlot(t, now = Date.now()) {
  const due = dueSlotByRun(t, now);
  /* kosmos#10153 review 3: a run the person left for the next run ("Leave it", repeatMissedLeftAt) is not due, so it is
     not missed (the row is not red) and its agent is not nudged for it, as if it had run. A rule set or changed after the
     leave already measures past it. */
  const left = t && t.repeat ? Date.parse(t.repeatMissedLeftAt || '') : NaN;
  return due !== null && Number.isFinite(left) && due <= left ? nextAfter(t.repeat, left) : due;
}
function dueSlotByRun(t, now) {
  if (!t || !t.repeat) return null;
  // review 4: with no run yet, from when the RULE was set (a rule put on an old task is not due at once).
  const raw = Date.parse(t.lastRunAt || t.repeatSetAt || t.createdAt || '');
  if (!Number.isFinite(raw)) return null;
  /* review 2: a run stamped more than a minute in the future (a clock stepped back) cannot say when the job last ran.
     (Measuring from "now" instead would wait for ever, one slot past each check.) A run reported a little early
     (08:59:50 for 09:00) is that slot's run, so the next is measured past a short grace. */
  if (raw > now + 60 * 1000) return null;
  /* review 3: the grace is for a RUN reported early, never for the moment the task was made (a task made at 08:55 for
     09:00 must be due at 09:00), and it is a small share of the period: at most 10 minutes, 2 for an hourly job, so a
     late run at 09:55 for the 09:00 slot still leaves 10:00 due; kosmos#7413: for slots two hours apart or more, the
     early window, up to 2 hours (kosmos#12130). */
  /* review 5: never before the rule itself: a slot that passed before the rule was set or changed is not missed. */
  const ruleFrom = Date.parse(t.repeatSetAt || t.createdAt || '');
  /* slice 2 review 2: a run made before the rule was set or changed answers nothing under it (its early grace would
     otherwise swallow the new rule's first slot: ran 08:50 hourly, changed to daily 9am at 08:55). */
  if (t.lastRunAt && Number.isFinite(ruleFrom) && raw < ruleFrom) return nextAfter(t.repeat, ruleFrom);
  const fromRun = t.lastRunAt ? raw + graceFor(t.repeat) : raw;
  const since = Number.isFinite(ruleFrom) ? Math.max(fromRun, ruleFrom) : fromRun;
  return nextAfter(t.repeat, since);
}
function waitingForNextRun(t, now = Date.now()) {
  if (!t || !t.repeat) return false;
  const due = dueSlot(t, now);
  // No time to measure from: treat it as work (due), never hide it.
  return due !== null && due > now;
}

/* kosmos#4787 slice 2: a run is MISSED when its scheduled time plus a grace has passed with no run reported since. The
   grace is the smaller of 15 minutes and a quarter of the period, so a job that starts a few minutes late is not called
   missed. Returns { count, more, lastAt } (the slots missed since the last run, counted up to MISSED_CAP, and the latest
   of them), or null when nothing is missed or there is no time to measure from (never claim a miss we cannot see). */
const MISS_GRACE_MS = 15 * 60 * 1000;
const MISSED_CAP = 99;
function missGraceFor(rule) {
  return Math.min(MISS_GRACE_MS, Math.floor(gapOf(rule) / 4));
}
function periodOf(rule) {
  const r = normalise(rule);
  return !r ? 0 : r.every === 'minutes' ? r.n * 60000 : r.every === 'hour' ? 3600000 : r.every === 'day' ? 86400000 : 7 * 86400000;
}
/* kosmos#5752: the shortest time between two slots, which sizes the graces: the period for one time a day, otherwise
   the smallest gap between the day's times, counting the wrap past midnight. The latest-slot walk keeps periodOf, so a
   lopsided pair (09:00 and 09:30) is never walked past. */
function gapOf(rule) {
  const r = normalise(rule);
  /* round 1: a rule that does not check out (a hand-edited stored list) is sized as its period, never read: hm() throws
     on a bad time, and fieldsOf runs for every task in the projects list. nextAfter and describe guard the same way. */
  if (!r || repeatProblem(r) || r.every !== 'day' || !Array.isArray(r.at)) return periodOf(r);
  const mins = r.at.map((a) => { const [h, m] = hm(a); return h * 60 + m; });
  let gap = 1440;
  for (let i = 0; i < mins.length; i += 1) gap = Math.min(gap, ((mins[(i + 1) % mins.length] - mins[i]) + 1440) % 1440 || 1440);
  return gap * 60000;
}
/* The latest scheduled slot at or before `ms`, never earlier than `from` (a slot that is itself due counts), or null.
   Walks forward from two periods back, so it takes a few steps whatever the gap (review 1: reading it off a capped
   count named a slot days old as the latest). */
function latestAtOrBefore(rule, from, ms) {
  if (from === null || from > ms) return null;
  let s = nextAfter(rule, Math.max(from - 1, ms - 2 * periodOf(rule) - 3600000));
  let last = null;
  while (s !== null && s <= ms) { last = s; s = nextAfter(rule, s); }
  return last;
}
/* slice 2: the ONE rule for which slot a run answers, shared by missedRuns and runIsLate so a row never says two
   contradictory things (review 4): the next slot when the run is at most the early window before it (a job that started
   at 08:50 for 09:00), otherwise the latest slot at or before the run. `firstSlot` is the rule's first slot. */
/* kosmos#7413: how far BEFORE a slot a run still answers it: the smaller of 2 hours and a quarter of the period. An hourly
   job keeps 15 minutes, as before; a daily or weekly job's run up to 2 hours early answers that slot, so it is neither
   late for the one before nor followed by a missed run. kosmos#12130: the cap was 30 minutes, and a daily 06:45 job run
   at 06:14 was marked late for the day before and then alerted missed. The late mark after a slot keeps the miss grace
   (15 minutes). One window for answeredSlot and firstUnanswered, so the late mark and the missed line still agree. */
const EARLY_ANSWER_MS = 2 * 60 * 60 * 1000;
function earlyWindowFor(rule) {
  return Math.min(EARLY_ANSWER_MS, Math.floor(gapOf(rule) / 4));
}
function answersEarly(rule, runAt, slot) { return slot !== null && runAt < slot && slot - runAt <= earlyWindowFor(rule); }
function answeredSlot(rule, firstSlot, at) {
  const next = nextAfter(rule, at);
  if (answersEarly(rule, at, next)) return next;
  return latestAtOrBefore(rule, firstSlot, at);
}
/* slice 2: is a run at `at` LATE? Late when the slot it answers had passed by more than the miss grace. A run more than
   the early window (kosmos#7413) before a slot answers the slot before it, so a weekly job run a day early is late for
   last week's run, and the next slot shows as missed if nobody runs it: the two agree. Before the rule's first slot (strictly
   after the rule was set, as in dueSlot) a run is never late. */
function runIsLate(t, at) {
  if (!t || !t.repeat) return false;
  const from = Date.parse(t.repeatSetAt || t.createdAt || '');
  if (!Number.isFinite(from)) return false;
  const ans = answeredSlot(t.repeat, nextAfter(t.repeat, from), at);
  // kosmos#10153 review 4: a slot the person left for the next run (dueSlot's floor) is not one a run can be late for.
  const left = Date.parse(t.repeatMissedLeftAt || '');
  if (ans !== null && Number.isFinite(left) && ans <= left) return false;
  return ans !== null && ans <= at && at - ans >= missGraceFor(t.repeat);
}
/* The first slot the last run did not answer: dueSlot, or the slot after it when the last run was reported up to the miss
   grace before it. Shared by missedRuns and skippedBefore (kosmos#5920), so the board's missed count and the misses a
   recovering run records can never start from different slots. */
function firstUnanswered(t, now) {
  let slot = dueSlot(t, now);
  /* review 1: a run reported up to the early window BEFORE its slot answers that slot (a job that started at 08:50 for
     09:00 ran; kosmos#7413 and #12130: up to 2 hours for a daily job), so it is never called missed. */
  /* review 2: only a run made under THIS rule (at or after it was set) answers its first slot early. */
  const lastRun = Date.parse(t.lastRunAt || '');
  const ruleFrom = Date.parse(t.repeatSetAt || t.createdAt || '');
  if (Number.isFinite(lastRun) && answersEarly(t.repeat, lastRun, slot)
    && !(Number.isFinite(ruleFrom) && lastRun < ruleFrom)) slot = nextAfter(t.repeat, slot);
  return slot;
}
/* kosmos#10944: does this repeating task hold its agent's work right now? Not between runs (waitingForNextRun), and not
   while the slot that is due was already answered by an early run (firstUnanswered, missedRuns' rule): an hourly run
   reported at 09:50 answers 10:00, so from 10:00 to 11:00 nothing is owed, nothing is missed, and the agent is free for
   other work. waitingForNextRun keeps its own answer (a 09:55 run leaves 10:00 due in its tests); the Assigner and the
   Prompter's open-work list ask this instead, so they agree with the missed count. The second arm matters only where
   the run grace is narrower than the early window (an hourly rule); for rules two hours or more apart the two are
   equal, so waitingForNextRun already covers an early run. */
function holdsNoWorkNow(t, now = Date.now()) {
  if (!t || !t.repeat) return false;
  if (waitingForNextRun(t, now)) return true;
  const slot = firstUnanswered(t, now);
  return slot !== null && slot > now;
}
function missedRuns(t, now = Date.now()) {
  if (!t || !t.repeat || t.isClosed === true || t.closedAt) return null;
  const grace = missGraceFor(t.repeat);
  let slot = firstUnanswered(t, now);
  if (slot === null || slot + grace > now) return null;
  const first = slot;
  let count = 0;
  while (slot !== null && slot + grace <= now && count < MISSED_CAP) { count += 1; slot = nextAfter(t.repeat, slot); }
  return { count, more: slot !== null && slot + grace <= now, lastAt: latestAtOrBefore(t.repeat, first, now - grace) };
}

/* kosmos#11034: the times of the scheduled runs missedRuns counts at `now`, oldest first, at most MISSED_CAP of them. */
function missedSlots(t, now = Date.now()) {
  if (!t || !t.repeat || t.isClosed === true || t.closedAt) return [];
  const grace = missGraceFor(t.repeat);
  const out = [];
  let slot = firstUnanswered(t, now);
  while (slot !== null && slot + grace <= now && out.length < MISSED_CAP) { out.push(slot); slot = nextAfter(t.repeat, slot); }
  return out;
}

/* kosmos#5920: the scheduled slots a run at `at` comes AFTER with none of them run: the slots missedRuns counts at `at`,
   less the one this run answers (answeredSlot, the same rule runIsLate uses). A recovery that lands hours late (a retry
   that held the agent) records ONE run, and moving lastRunAt past the slots it skipped would otherwise make them vanish
   from the count and from the history. Returns { count, more, firstAt, lastAt }, or null when it skipped none. lastAt is
   the last slot COUNTED: past MISSED_CAP it is the cap's slot, and `more` says there were more. */
function skippedBefore(t, at) {
  if (!t || !t.repeat || !Number.isFinite(at)) return null;
  const grace = missGraceFor(t.repeat);
  let slot = firstUnanswered(t, at);
  if (slot === null) return null;
  // With no time the rule was set there is no first slot to answer from (runIsLate says not late there): claim nothing.
  const from = Date.parse(t.repeatSetAt || t.createdAt || '');
  if (!Number.isFinite(from)) return null;
  const answered = answeredSlot(t.repeat, nextAfter(t.repeat, from), at);
  const skipped = (s) => s !== null && s + grace <= at && (answered === null || s < answered);
  let count = 0; let first = null; let last = null;
  while (skipped(slot) && count < MISSED_CAP) { count += 1; if (first === null) first = slot; last = slot; slot = nextAfter(t.repeat, slot); }
  return count ? { count, more: skipped(slot), firstAt: first, lastAt: last } : null;
}

/* kosmos#5920 reviews 1 and 2: the time a run due at `at` must be recorded BEFORE so it answers `at`: the next slot less
   the early window (a record inside it answers the next slot early, which would count this run as missed; kosmos#7413:
   the window answersEarly uses, so the two never disagree),
   rounded down to the minute, so "before 9:22am" can be read to the minute and is never past the real limit (09:22:30
   for runs at 09:00 and 09:30). null with no next slot, when that time has already passed at `now` (no deadline is left
   to meet), and when it is not after the due slot itself (two times a minute apart: the floor lands on the due slot). */
function recordBy(rule, at, now = Date.now()) {
  const next = nextAfter(rule, at);
  if (next === null) return null;
  const by = Math.floor((next - earlyWindowFor(rule)) / 60000) * 60000;
  return by > now && by > at ? by : null;
}

/* The card: a task on hold misses nothing, and nor does a task in a paused or archived project (projectPaused and
   projectArchived, as tasks.allTasks and the projects list set them): Kosmos neither nudges about nor hands out any of
   them (#4771), as repeatdue and missedtell skip them. */
function restingOf(t) {
  return Boolean(t && (t.onHold === true || t.projectPaused === true || t.projectArchived === true));
}
/* Slice B: the missed slots inside each down time (`downs`, engine/boardup.js, as ms pairs), newest down time first,
   from the same first slot and grace that missedRuns counts from. Each down time is found by seeking to it (nextAfter),
   not by walking every missed slot, so a recent one is seen even past the count's cap. At most MISSED_CAP different
   slots are counted; past that, `capped`. kosmos#10146: shared by missedLine and missedtell.unreviewedMissedDown. */
function missedWhileDown(t, now = Date.now(), downs = []) {
  if (!t || !t.repeat) return { count: 0, capped: false };
  const grace = missGraceFor(t.repeat);
  const first = firstUnanswered(t, now);
  const offSet = new Set();
  let capped = false;
  const newestFirst = (downs || []).filter((d) => d && Number.isFinite(d.from) && Number.isFinite(d.to)).sort((a, b) => b.to - a.to);
  let steps = 0;   // overlapping down times re-walk slots already counted, so the walk itself is bounded too
  for (const d of first === null ? [] : newestFirst) {
    if (d.to < first) break;   // newest first: nothing older can hold a missed slot
    for (let slot = d.from <= first ? first : nextAfter(t.repeat, d.from - 1); slot !== null && slot <= d.to && slot + grace <= now; slot = nextAfter(t.repeat, slot)) {
      if ((steps += 1) > 4 * MISSED_CAP) { capped = true; break; }
      if (offSet.has(slot)) continue;   // down times that overlap name a slot once
      if (offSet.size >= MISSED_CAP) { capped = true; break; }
      offSet.add(slot);
    }
    if (capped) break;
  }
  return { count: offSet.size, capped };
}
/* kosmos#9655 (feedback: a daily task's next run kept moving forward while days passed with no run, and nothing on the
   task said so): one sentence for the missed runs, said from the last run, printed by `kosmos task show`.
   "The last run was last Saturday at 9:05am; 3 scheduled runs since then did not happen." With one miss: "The last run was yesterday at 9am; the run
   due today at 9am did not happen." With no run under this rule yet (none, or one made before the rule was set): "No run
   yet; 3 scheduled runs did not happen, the latest due today at 9am." '' when nothing is missed. It says only that the runs
   did not happen. Slice B: `downs` are the times Kosmos was not running (engine/boardup.js, as ms pairs); missed runs due
   in them are said as such ("2 of them due while Kosmos was not running"). Nothing else about why is known here. */
/* kosmos#10696 review 2: `opts.asked`: a holder's post may have been the run, so the runs are "not recorded" rather than
   "did not happen", beside the question. */
function missedLine(t, now = Date.now(), downs = [], opts = {}) {
  const gone = opts && opts.asked === true ? { one: 'is not recorded', many: 'are not recorded' } : { one: 'did not happen', many: 'did not happen' };
  if (restingOf(t)) return '';
  const missed = missedRuns(t, now);
  if (!missed || !(missed.count >= 1)) return '';
  const many = (missed.more ? 'more than ' : '') + missed.count + ' scheduled runs';
  const latest = whenWords(missed.lastAt, now);
  const { count: offCount, capped } = missedWhileDown(t, now, downs);
  const single = missed.count === 1 && !missed.more;
  /* The words name the due time, not a cause: a down time is looked up at the slot itself, so Kosmos may have been back
     inside the grace, or gone just after it. */
  const offWords = !offCount ? '' : single ? '; Kosmos was not running when it was due'
    : offCount === missed.count && !missed.more && !capped ? ', all due while Kosmos was not running'
      : ', ' + (capped ? 'at least ' : '') + offCount + ' of them due while Kosmos was not running';
  const lastRun = Date.parse(t.lastRunAt || '');
  const ruleFrom = Date.parse(t.repeatSetAt || t.createdAt || '');
  const ranUnderRule = Number.isFinite(lastRun) && !(Number.isFinite(ruleFrom) && lastRun < ruleFrom);
  /* kosmos#10153 reviews 5 and 7: runs the person left (dueSlot's floor) are not counted, so the count would read as if
     they had run: say they were left. */
  const left = Date.parse(t.repeatMissedLeftAt || '');
  if (!ranUnderRule) {
    // Review 7: beside the question, "no run is recorded yet", never "no run yet".
    const none = opts && opts.asked === true ? 'No run is recorded yet; ' : 'No run yet; ';
    const leftNoRun = Number.isFinite(left) ? ' (earlier missed runs were left for the next run)' : '';
    return single ? none + 'the run due ' + latest + ' ' + gone.one + offWords + leftNoRun + '.'
      : none + many + ' ' + gone.many + offWords + leftNoRun + ', the latest due ' + latest + '.';
  }
  const since = 'The last run was ' + whenWords(lastRun, now) + '; ';
  const leftWords = Number.isFinite(left) && left > lastRun ? ' (earlier missed runs were left for the next run)' : '';
  return single ? since + 'the run due ' + latest + ' ' + gone.one + offWords + leftWords + '.'
    : since + many + (leftWords ? '' : ' since then') + ' ' + gone.many + offWords + leftWords + '.';
}

/* kosmos#10696 part 1: before a missed run is called missed, look for it. The latest post in the task's own project room
   by one of its holders (an open part's agent) inside the missed run's window: from the slot's early window (a run that
   early answers it, earlyWindowFor), never before the last recorded run or the rule itself, up to the next slot or now.
   { id, at, from, file } (file: the post's first attached file's name, or null), or null. `rows` as messages.record()
   gives them; a post the person deleted is not in them. Kosmos never records the run itself: the post may be about
   something else, so the line asks. Pure. */
function runPostFor(t, projectId, slot, rows, now = Date.now()) {
  if (!t || !t.repeat || typeof projectId !== 'string' || !Number.isFinite(slot) || !Array.isArray(rows) || rows.length === 0) return null;
  const who = new Set(require('./tasks').partsOf(t).filter((x) => x && x.who && !x.closedAt).map((x) => x.who));
  if (who.size === 0) return null;
  /* kosmos#12130 review 1: once no record-by time is left, a record made now answers the next slot (answeredSlot), so
     offering to record this post as this slot's run would mark the next run done. The plain line is said instead. */
  if (recordBy(t.repeat, slot, now) === null) return null;
  let from = slot - earlyWindowFor(t.repeat);
  const lastRun = Date.parse(t.lastRunAt || '');
  if (Number.isFinite(lastRun) && lastRun >= from) from = lastRun + 1;   // a post before the last run was that run's
  const ruleAt = Date.parse(t.repeatSetAt || t.createdAt || '');   // review 7: as missedLine, the task's birth when no rule time
  if (Number.isFinite(ruleAt) && ruleAt > from) from = ruleAt;
  /* Review 1: up to the next slot's early window, where a run answers that slot instead (answersEarly). */
  const next = nextAfter(t.repeat, slot);
  const to = Number.isFinite(next) ? Math.min(now, next - earlyWindowFor(t.repeat) - 1) : now;
  let best = null;
  for (const r of rows) {
    // Review 5: only an id of the board's own shape, since it is typed into panes and into a quoted --note.
    if (!r || r.kind !== 'post' || r.project !== projectId || !who.has(r.from) || typeof r.id !== 'string' || !/^[A-Za-z0-9._-]{1,80}$/.test(r.id)) continue;
    const at = Date.parse(r.at);
    if (!Number.isFinite(at) || at < from || at > to || (best && at < best.at)) continue;
    const f = Array.isArray(r.attachments) && r.attachments[0] ? r.attachments[0] : r.attachment;
    best = { id: r.id, at, from: r.from, file: f && typeof f.name === 'string' && f.name ? f.name : null };
  }
  return best;
}

/* kosmos#10696 part 1: the words that ask, for every line that would say a run was missed. `nameOf` names the poster;
   review 1: `self`, the agent the line is typed to, reads "you posted" when it is the poster. */
function runPostWords(post, now = Date.now(), nameOf = (s) => s, self = null) {
  if (!post) return '';
  const name = self && post.from === self ? 'you' : require('./agentnudge').plainWords(nameOf(post.from), 60);
  const file = post.file ? ' with the file ' + require('./agentnudge').plainWords(post.file, 80) : '';
  return name + ' posted ' + post.id + file + ' in the room ' + whenWords(post.at, now) + ': was that the run?';
}

/* The room's posts for runPostFor, best effort: none when the log cannot be read (the line then says missed, as before).
   Review 2: and none while the projects file is unreadable, when an earlier project's posts under the same name are kept
   (#7367), so a line never names another project's post. */
/* Review 1 (cost): the task list reads fieldsOf for every task on every poll, so the page's lookup walks only one
   project's posts, grouped once per change of the log (its row count, last row and project stamps). */
let ROOM_POSTS = null;
function roomPostsOf(projectId) {
  /* Review 2: keyed BEFORE the log is read: its file's identity, size and time, and the projects' birth stamp (a new
     object whenever the projects file changes, projectborn), so an unchanged log costs one stat and no copy. */
  let key;
  let born;
  try {
    const messages = require('./messages');
    let st = null;
    try { st = require('node:fs').statSync(messages.LOG_FILE); } catch { st = null; }
    born = require('./projectborn').snapshot();
    key = st ? st.ino + ':' + st.size + ':' + st.mtimeMs : 'none';
  } catch { return []; }
  // Review 3: a copy, so a caller that sorts or splices it never changes what later reads see (as messages.record()).
  if (ROOM_POSTS && ROOM_POSTS.key === key && ROOM_POSTS.stamp === born.stamp) return (ROOM_POSTS.map.get(projectId) || []).slice();
  let got;
  try { got = require('./messages').record(); } catch { return []; }
  if (!got || !got.ok || !Array.isArray(got.rows)) { ROOM_POSTS = null; return []; }
  // Review 3: unknown birth stamps use no post, and that answer is kept too, so each poll is one stat until either file changes.
  if (got.stampsUnknown) { ROOM_POSTS = { key, stamp: born.stamp, map: new Map() }; return []; }
  const rows = got.rows;
  const map = new Map();
  for (const r of rows) {
    if (!r || r.kind !== 'post' || typeof r.project !== 'string') continue;
    if (!map.has(r.project)) map.set(r.project, []);
    map.get(r.project).push(r);
  }
  ROOM_POSTS = { key, stamp: born.stamp, map };
  return (ROOM_POSTS.map.get(projectId) || []).slice();
}

/* kosmos#10696 part 2: a title that names a weekday the rule never runs on ("Monday report" repeating every Friday) is
   said, once when the rule is saved and on the task page: '' when they agree. Only a weekly rule can disagree: an
   hourly, daily or minutes rule runs on every day, the named one too. Only whole day names count, singular or plural
   and in any case ("monday", "Mondays"): a short form like "Sat" or "Sun" is an ordinary word too often to read as a
   day. A title naming several days agrees when one of them is the rule's day. */
const TITLE_DAY_RE = /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/gi;
function titleDayClash(sentence, rule) {
  const r = rule && typeof rule === 'object' ? normalise(rule) : null;
  if (!r || r.every !== 'week' || !Number.isInteger(r.day) || typeof sentence !== 'string') return '';
  const named = [...new Set([...sentence.matchAll(TITLE_DAY_RE)].map((m) => m[1].toLowerCase()))];
  if (named.length === 0 || named.includes(DAY_NAMES[r.day].toLowerCase())) return '';
  const cap = (d) => d.charAt(0).toUpperCase() + d.slice(1);
  const list = named.map(cap);
  const said = list.length === 1 ? list[0] : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  return 'The title says ' + said + ', but it repeats on ' + DAY_NAMES[r.day] + 's.';
}

/* kosmos#10972 (#10936 item 5): the one-step fix beside "Check the day": the title with its weekday changed to the rule's,
   each use keeping its case and plural ("Monday report" on Fridays reads "Friday report"; "MONDAYS" reads "FRIDAYS").
   '' when there is no single safe edit: no clash, two or more different days named (which one meant the rule's day is
   a guess), or a new title over the edit limit (TITLE_FIX_MAX, tasks.js SENTENCE_MAX; a test holds them equal). Only
   the title is offered: changing the rule's day is already one command. */
const TITLE_FIX_MAX = 200;
function titleDayFix(sentence, rule) {
  if (!titleDayClash(sentence, rule)) return '';
  // Round 1: a title holding a control character (a tab, an escape) is saved changed by the edit (setText makes them
  // spaces), and one holding a format character (a direction override) is not safe to print to a terminal, so no fix is
  // offered for either; the clash is still said. The zero-width joiners an emoji or a name needs stay. What is offered
  // can therefore be printed exactly as it is (both CLIs and kosmos task show do).
  // Round 2: line and paragraph separators (they break a line on some terminals) and a lone surrogate (the Mac CLI's
  // JSON reading cannot give it back) are refused the same way.
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u.test(sentence.replace(/[\u200c\u200d]/g, ''))) return '';
  const named = new Set([...sentence.matchAll(TITLE_DAY_RE)].map((m) => m[1].toLowerCase()));
  if (named.size !== 1) return '';
  const to = DAY_NAMES[normalise(rule).day];
  const fixed = sentence.replace(TITLE_DAY_RE, (whole, day) => {
    const word = day === day.toUpperCase() && day.length > 1 ? to.toUpperCase()
      : day.charAt(0) === day.charAt(0).toUpperCase() ? to : to.toLowerCase();
    return word + whole.slice(day.length);   // the plural "s" as it was written
  });
  return fixed.length <= TITLE_FIX_MAX ? fixed : '';
}

/* kosmos#10972: the line an agent reads after "Check the day" (the repeat answer in both CLIs, and kosmos task show):
   the edit to run, with the title in single quotes, which bash, zsh and PowerShell take literally. PowerShell also ends
   a single-quoted string at the curly single quotes (U+2018 to U+201B), so a title holding any of those, or a plain ',
   has no one spelling safe in every shell (round 1 ran a command from such a title in pwsh). Nor do two more (round 2):
   a " or a \ (Windows PowerShell 5.1 drops or doubles them handing an argument to a program), and a leading dash (which
   a CLI could read as an option). For all of these the line gives the title and leaves the quoting to the agent, for its
   own shell (round 3: a shape in double quotes would have a $ in the title expanded). cmd.exe takes no quote as '
   at all, so a title holding & | < > ^ or % gets this form too (round 7: pasted there, & would start a second command).
   A title the person wrote (added on the page, or reworded there: personWords) is not an agent's to change (setText
   refuses it), so then the line says to ask the person, whose task page has the button (round 3).
   titleFixBody is the line without its lead words, for kosmos task show's "Fix the title" field (the run form's
   label is FIX_LINE_SHELLS_LABEL).
   Task 63 (Fleet Builders): the board cannot know the agent's shell, and cmd.exe splits a single-quoted title at its
   spaces, so the ready-to-run form's lead words say which shells it is for and what cmd.exe needs, before the command
   (review 2: after it, a pasted line is a bash syntax error), and kosmos task show's field label says the same
   (FIX_LINE_SHELLS_LABEL). Double quotes are safe there:
   every title holding " or a cmd.exe special, ! included for delayed expansion, already gets the type-it form. The
   project id is printed bare, so a missing id, or one that is not a plain slug, gets the type-it form too. */
const FIX_LINE_UNSAFE = /['"\\\u2018-\u201b&|<>^%!]|^-/;
const FIX_LINE_ID = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const FIX_LINE_SHELLS = 'in bash, zsh or PowerShell; in cmd.exe, use double quotes in place of the single quotes';
const FIX_LINE_SHELLS_LABEL = 'Fix the title (' + FIX_LINE_SHELLS + ')';
function titleFixBody(project, number, fixed, { personWords = false } = {}) {
  if (typeof fixed !== 'string' || !fixed || !Number.isSafeInteger(number)) return { kind: '', body: '' };
  // Round 7: the body itself says to ask, since kosmos task show prints it without the line's lead words.
  if (personWords) return { kind: 'person', body: fixed + " (ask the person: they wrote this title, and the button on the task's page changes it in one step)" };
  const p = String(project || '');
  const idWords = !p ? '<the project id>' : !FIX_LINE_ID.test(p) ? '<the project id, quoted for your shell>' : '';
  if (idWords) return { kind: 'type', body: fixed + ' (kosmos task edit ' + idWords + ' ' + number + ' --title <the new title, quoted for your shell>)' };
  if (FIX_LINE_UNSAFE.test(fixed)) return { kind: 'type', body: fixed + ' (kosmos task edit ' + p + ' ' + number + ' --title <the new title, quoted for your shell>)' };
  return { kind: 'run', body: 'kosmos task edit ' + p + ' ' + number + " --title '" + fixed + "'" };
}
const FIX_LINE_LEAD = { run: 'To fix the title (' + FIX_LINE_SHELLS + '): ', type: 'To fix the title, change it to: ', person: 'To fix the title, change it to: ' };
function titleFixLine(project, number, fixed, opts) {
  const { kind, body } = titleFixBody(project, number, fixed, opts);
  return body ? FIX_LINE_LEAD[kind] + body : '';
}
/* The words are the person's: as setText's refusal reads them. */
const personWordsOf = (t) => !!t && (t.addedVia === 'screen' || t.textByPerson === true);
/* kosmos#10972, after the rebase review: a webhook's task title is outside text, which Kosmos everywhere else prints
   marked as such (tasklist's titleOf). A fix line would hand it to an agent bare, as a ready-to-run command in Kosmos's
   own voice, so the agent-facing places (the repeat answer, kosmos task show) offer no fix for it. The person's button
   on the page stays: they see the exact new title before they press.
   Task 63: a webhook title the person has since reworded on the page still gets no agent line. That errs toward
   silence on purpose: textByPerson is set by a detail-only edit too, so it cannot tell a reworded title from a
   webhook's own words, and kosmos task show still marks the title as outside text. The row's repeatTitleFix
   (fieldsOf) is kept for every task: the page's button reads it, and as a data field it holds no more than the task's
   own sentence does; every fix line for an agent is withheld. */
const outsideWordsOf = (t) => !!t && t.addedVia === 'webhook';

/* kosmos#4787 slice 1b: the fields a screen shows for a repeating task (its rule in words, its next run in this board's
   own time), one derivation for every route that hands tasks to the page (/api/tasks and the projects list). A closed
   task has no next run. */
function fieldsOf(t, now = Date.now()) {
  if (!t || !t.repeat || t.isClosed === true || t.closedAt) return {};
  const nextAt = nextAfter(t.repeat, now);
  const out = { repeatWords: describe(t.repeat), repeatNextAt: nextAt, repeatNextWords: whenWords(nextAt, now) };
  const clash = titleDayClash(t.sentence, t.repeat);   // kosmos#10696 part 2
  if (clash) out.repeatTitleClash = clash;
  const fix = titleDayFix(t.sentence, t.repeat);   // kosmos#10972
  if (fix) out.repeatTitleFix = fix;
  /* review 5: when the next slot would become missed, so an open screen knows when to read again. Review 6: the first
     slot whose grace has NOT yet passed (read at 09:05 for a 9am slot, that is 09:15 today, not 09:15 tomorrow). */
  const grace = missGraceFor(t.repeat);
  const pending = nextAfter(t.repeat, now - grace);
  if (pending !== null) out.repeatMissAfter = pending + grace;
  /* slice 2: the missed runs, in the board's own time like the next run. kosmos#9655: none on a task on hold or in a paused project, as missedLine. */
  const missed = restingOf(t) ? null : missedRuns(t, now);
  if (missed) Object.assign(out, { repeatMissed: missed.count, repeatMissedMore: missed.more, repeatMissedAt: missed.lastAt, repeatMissedWords: whenWords(missed.lastAt, now) });
  /* kosmos#9655: the same runs as one sentence from the last run (missedLine), for `kosmos task show`. */
  let downs = [];
  try { downs = require('./boardup').downs(now); } catch { downs = []; }   // slice B: best effort, a courtesy in the words
  /* kosmos#10696 part 1: a holder's post inside the missed run's window, asked about beside the line (review 2: which
     then says the runs are not recorded, never that they did not happen). */
  const post = missed && typeof t.projectId === 'string' ? runPostFor(t, t.projectId, missed.lastAt, roomPostsOf(t.projectId), now) : null;
  const line = missedLine(t, now, downs, { asked: Boolean(post) });
  if (line) out.repeatMissedLine = line;
  /* The page names the agent as the board does (tskAgentName), so the parts go separately; repeatRunPostWords is the
     same question in session names, for a reader without the roster. */
  if (post) Object.assign(out, { repeatRunPost: post.id, repeatRunPostFrom: post.from, repeatRunPostWhen: whenWords(post.at, now),
    ...(post.file ? { repeatRunPostFile: require('./agentnudge').plainWords(post.file, 80) } : {}), repeatRunPostWords: runPostWords(post, now) });   // review 7: the file name as the agent lines have it
  return out;
}

/* kosmos#6894: what a recorded run puts in the project room, or null for nothing: { text, note, reading } (note and
   reading are what the line says, '' for a part it does not), so the route can remember exactly what the room heard.
   Only a run that CHANGED something is said, so a task every 30 minutes does not fill the room.
   - Without `said` (the room has heard nothing of this task since the board started): the run's own change, as
     recordRun saw it (`prev` is tasks.runBefore(after)): a note that is the new last change and not word for word the
     last one, or a reading that differs from the one before (a duplicate's corrected reading too).
   - With `said` ({ note, reading }: what the room was last told): measured against THAT, so a change held back by the
     route's hour is said on the first run after it (the task's latest change note; review 5: never a copy held aside,
     which outlived the runs that replaced it) and "was" is a reading the room saw. This side reads the task's state, not the single run, on purpose: it is catching the room up.
   Kosmos says it, in its own voice (messages.roomNote). */
const ROOM_SENTENCE_MAX = 120;
function roomPlain(s, max) { return require('./agentnudge').plainWords(String(s == null ? '' : s).replace(/\p{Cf}/gu, ''), max); }
function sameWords(a, b) { return String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim(); }
function roomRunLine(prev, after, said) {
  if (!after || !after.repeat || !after.lastRunAt) return null;
  const nowReading = after.verified && typeof after.verified.value === 'string' ? after.verified.value : '';
  let note = '';
  let reading = '';
  let was = '';
  if (said) {
    const latest = typeof after.lastChangeNote === 'string' ? after.lastChangeNote : '';
    if (latest && !sameWords(latest, said.note)) note = latest;
    if (nowReading && nowReading !== (said.reading || '')) { reading = nowReading; was = said.reading || ''; }
  } else {
    const before = prev && typeof prev.verified === 'string' ? prev.verified : '';
    if (nowReading && nowReading !== before && (after.duplicate || after.verified.at === after.lastRunAt)) { reading = nowReading; was = before; }
    if (!after.duplicate && after.lastChangeAt === after.lastRunAt && typeof after.lastChangeNote === 'string' && after.lastChangeNote
      && !sameWords(after.lastChangeNote, prev && prev.changeNote)) note = after.lastChangeNote;
  }
  if (!note && !reading) return null;
  const parts = [];
  if (note) parts.push(roomPlain(note, NOTE_MAX));
  if (reading) parts.push('reading ' + roomPlain(reading, VALUE_MAX) + (was ? ' (was ' + roomPlain(was, VALUE_MAX) + ')' : ''));
  return { text: 'Task #' + after.number + ', "' + roomPlain(after.sentence || '', ROOM_SENTENCE_MAX) + '" (' + describe(after.repeat) + '): ' + parts.join('; '), note, reading };
}

/* kosmos#9142 (#9096 item 4, an agent's feedback): a repeating task's recent occurrences, one row per SCHEDULED SLOT,
   newest first. Review 2: the rows come from the schedule and the runs, never from the miss records' counts (a record
   stands for a stretch, told once per stall, and summing or spreading them double-counted and hid misses). So:
   - a slot a run answered (answeredSlot, the late mark's rule; the first run for a slot) is `delivered`, `late` or not
     (computed from the slot, as runIsLate), with `at` and who ran it, even before the slot's time (an early run);
   - a slot past its miss grace that no run answered is `missed`;
   - either kind carries `review` (told / unreached / asked, and `who`) only when a miss record names THAT slot (a record
     names the latest slot of its stretch); otherwise no review is claimed, since whether anyone is told depends on the
     reviewer, a pause, a hold and the throttle, which this cannot see;
   - a run before the rule's first slot answered none: `due` is null.
   Only since the current rule was set (repeatSetAt), as the late mark. Bounded: at most `max` rows, and the slot walk
   takes at most `max` steps back from now. Pure; never throws. */
const OCCURRENCES_MAX = 10;
function occurrences(t, rows, now = Date.now(), max = OCCURRENCES_MAX) {
  try {
    if (!t || !t.repeat || !Array.isArray(rows)) return [];
    const rule = t.repeat;
    const from = Date.parse(t.repeatSetAt || t.createdAt || '');
    if (!Number.isFinite(from)) return [];
    const first = nextAfter(rule, from);
    const grace = missGraceFor(rule);
    const leftMs = Date.parse(t.repeatMissedLeftAt || '');
    const flag = (v) => v === true || v === 'true';
    /* Review 4: a closed task stops at its close, as missedRuns does: no slot after it is missed. */
    const closedAt = Date.parse(t.closedAt || '');
    const end = (t.isClosed === true || t.closedAt) && Number.isFinite(closedAt) ? Math.min(now, closedAt) : now;
    // The newest past-grace slots (at most `max`), walked first: they bound which runs can reach the rows shown.
    const walked = [];
    let s = latestAtOrBefore(rule, first, end - grace);
    for (let k = 0; s !== null && s >= first && k < max; k += 1) { walked.push(s); s = latestAtOrBefore(rule, first, s - 1); }
    /* Review 3: a run older than the oldest walked slot (less its early window) cannot reach the rows shown, since every
       walked slot makes a row; it is skipped before answeredSlot, so a long history costs a scan, not a slot sum per run.
       When the walk reached the first slot, nothing is older, and runs before the first slot still count. */
    const reachedFirst = walked.length < max;
    const floor = reachedFirst ? from : walked[walked.length - 1] - earlyWindowFor(rule);
    const bySlot = new Map();   // slot ms -> the first run that answered it
    const early = [];           // runs before the first slot (they answered none)
    const told = new Map();     // slot ms -> the latest miss record naming it
    let skewed = false;         // review 5: a run stamped ahead was seen
    for (const r of rows) {
      if (!r || typeof r !== 'object') continue;
      const at = Date.parse(r.at || '');
      if (!Number.isFinite(at) || at < from) continue;
      if (r.kind === 'run') {
        /* Review 4: a run stamped more than a minute ahead (a clock stepped back) answers nothing, as dueSlot reads it.
           Review 5: and then no slot is claimed missed either, as missedRuns claims none: that run may have been the
           very run a slot shows missed. */
        if (at > now + 60 * 1000) { skewed = true; continue; }
        if (at < floor) continue;
        const run = { at, person: flag(r.person), by: r.by ? String(r.by) : '' };
        const due = answeredSlot(rule, first, at);
        if (due === null) { early.push(run); continue; }
        const had = bySlot.get(due);
        if (!had || at < had.at) bySlot.set(due, run);   // review 2: the first run for a slot
      } else if (r.kind === 'missed') {
        const slot = Date.parse(r.slot || '');
        if (!Number.isFinite(slot) || slot < first) continue;
        const person = flag(r.person);
        told.set(slot, { review: person ? 'asked' : (flag(r.reached) ? 'told' : 'unreached'), who: !person && r.told ? String(r.told) : '' });
      }
    }
    const slots = new Set([...walked, ...bySlot.keys(), ...told.keys()]);
    const iso = (ms) => new Date(ms).toISOString();
    const out = [];
    for (const slot of slots) {
      if (slot < first) continue;
      const run = bySlot.get(slot);
      // Review 3: a slot a run already answered shows even before its time (a run in the early window); an unanswered
      // one waits for its time and its grace.
      if (!run && slot > end) continue;
      const rev = told.get(slot);
      const review = rev ? { review: rev.review, ...(rev.who ? { who: rev.who } : {}) } : {};
      if (run) {
        // Review 3 NIT: late is computed from the slot (runIsLate's rule), so a record from before the late field reads right.
        // kosmos#10153 review 7: and, as runIsLate, a slot the person left is not one a run can be late for.
        out.push({ kind: 'delivered', due: iso(slot), at: iso(run.at), late: !(Number.isFinite(leftMs) && slot <= leftMs) && run.at - slot >= grace,
          ...(run.person ? { person: true } : (run.by ? { by: run.by } : {})), ...review });
      } else if (!skewed && slot + grace <= end) {
        out.push({ kind: 'missed', due: iso(slot), ...review });
      }
    }
    for (const run of early) {
      out.push({ kind: 'delivered', due: null, at: iso(run.at), late: false, ...(run.person ? { person: true } : (run.by ? { by: run.by } : {})) });
    }
    const key = (o) => Date.parse(o.due || o.at || '') || 0;
    out.sort((a, b) => key(b) - key(a));
    return out.slice(0, Math.max(0, max));
  } catch {
    return [];
  }
}

/* kosmos#9142: one occurrence row in words, for an agent reader (the CLIs print it beside the row's due time). `nameOf`
   turns a session name into the name the page shows; the person is "the person", as taskactphrase words it for agents. */
function occurrenceWords(row, nameOf = (s) => s) {
  const name = (s) => { try { return String(nameOf(s) || s); } catch { return String(s); } };
  if (!row || typeof row !== 'object') return '';
  // What happened to its miss, only when a record names this slot (review 2).
  const rv = row.who ? 'its reviewer ' + name(row.who) : 'its reviewer';   // review 5: never "undefined"
  const review = row.review === 'told' ? rv + ' was told it was missed'
    : row.review === 'unreached' ? rv + ' could not be reached about the miss'
    : row.review === 'asked' ? 'the person was asked about the miss (Needs Your Decision)' : '';
  if (row.kind === 'delivered') {
    const who = row.person ? 'the person' : (row.by ? name(row.by) : 'someone');
    if (row.due === null) return 'delivered by ' + who + ' before its first scheduled run';
    return (row.late ? 'delivered late' : 'delivered on time') + ' by ' + who + (review ? '; ' + review : '');
  }
  if (row.kind === 'missed') return 'missed' + (review ? '; ' + review : '');
  return '';
}

module.exports = { missedSlots, gapOf, titleDayClash, runPostFor, runPostWords, roomPostsOf, missedLine, missedWhileDown, occurrences, occurrenceWords, OCCURRENCES_MAX, roomRunLine, sameWords, VALUE_MAX, valueProblem, normValue, EVERY, DAY_NAMES, NOTE_MAX, repeatProblem, normalise, nextAfter, describe, noteProblem, fromWords, waitingForNextRun, holdsNoWorkNow, whenWords, fieldsOf, dueSlot, missedRuns, skippedBefore, recordBy, missGraceFor, earlyWindowFor, latestAtOrBefore, runIsLate, answeredSlot, MISSED_CAP, titleDayFix, titleFixLine, TITLE_FIX_MAX, titleFixBody, personWordsOf, outsideWordsOf, FIX_LINE_SHELLS_LABEL };
