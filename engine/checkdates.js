'use strict';
/**
 * kosmos#9513: an agent's task on which nothing can be looked at before a day that has not come, so the Prompter has
 * nothing to nudge it about: it reported the checks that were due, and the rest wait for their day.
 *
 * A check is words (tasks.doneWhen), and says what finished means, not what work is left. So all of these must hold, and
 * anything else counts as open work, as before:
 *   - at least one check is reported met (or unmet with its part moved to another task), by a time after this agent was
 *     last given a part of the task; every check not reported waits; one reported unmet is work left, whatever its date;
 *   - a waiting check BEGINS with its day: "2026-12-05: the export still runs", "on 2026-12-05: ...", or "after" / "not
 *     before" / "no earlier than" / "check on" / "check again on" / "recheck on" 2026-12-05 ...; a day with a time is not
 *     read, and words of a deadline (by, before, until, sooner, latest, deadline, due) after it make it one. A day and a
 *     colon is what the card asks for; "2026-12-05: the draft is sent" reads the same, and waits too;
 *   - that day is at most MAX_AHEAD_DAYS away (a mistyped year must not silence a task for ever);
 *   - every open part is this agent's; the task does not repeat (a due run is owed whatever its checks say); its due date,
 *     if it has one, has not passed.
 */
const { localStamp, dayPassed } = require('./localstamp');

const MAX_AHEAD_DAYS = 90;
const DAY = '(\\d{4}-\\d\\d-\\d\\d)';
const COLON = new RegExp('^(?:on\\s+)?' + DAY + '\\s*(?::|$)', 'i');
const WORDED = new RegExp('^(after|not before|no earlier than|check(?: again)? on|re-?check on)\\s+' + DAY + '(?![\\dT-])', 'i');
const DEADLINE = /\b(?:by|before|until|till|sooner|earlier|latest|deadline|due)\b/i;

/* The day a check waits for, with whether that day itself is too early; null when it says none. */
function notBefore(words) {
  const s = String(words == null ? '' : words).trim();
  const colon = COLON.exec(s);
  const worded = colon ? null : WORDED.exec(s);
  if (!colon && !worded) return null;
  const day = colon ? colon[1] : worded[2];
  if (DEADLINE.test(s.slice((colon || worded)[0].length))) return null;
  const d = new Date(day + 'T12:00:00Z');
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== day) return null;   // 2026-02-30 is no day
  return { day, after: !!worded && /^after$/i.test(worded[1]) };
}

/* Is that day still to come, on this computer's calendar, and near enough to wait for? */
function stillToCome(words, now) {
  const at = notBefore(words);
  const today = localStamp(now);
  if (!at || today === null) return false;
  const d = new Date(now);
  const far = localStamp(new Date(d.getFullYear(), d.getMonth(), d.getDate() + MAX_AHEAD_DAYS, 12).getTime());
  if (far === null || at.day > far.slice(0, 10)) return false;
  return at.after ? !dayPassed(at.day, now) : at.day > today.slice(0, 10);
}

/** Does `session` have nothing it can do on `t` before a day to come (the rules above)? */
function waitsForADate(t, session, now = Date.now()) {
  const tasks = require('./tasks');
  const results = tasks.checkResultsOf(t);
  if (!results || t.repeat || dayPassed(t.dueDate, now)) return false;
  const open = tasks.partsOf(t).filter((x) => x && !x.closedAt);
  if (!open.length || open.some((x) => x.who !== session)) return false;
  const given = Math.max(...open.map((x) => Date.parse(x.movedAt || x.createdAt || t.createdAt || '') || 0));
  let waiting = 0;
  let reported = 0;
  for (let i = 0; i < results.length; i += 1) {
    const r = results[i];
    if (r) {
      if ((r.met !== true || r.replaced) && !r.movedTo) return false;   // kosmos#9803: met before a replaced file is not met
      if (Date.parse(r.at || '') > given) reported += 1;
      continue;
    }
    if (!stillToCome(t.doneWhen[i], now)) return false;
    waiting += 1;
  }
  return waiting > 0 && reported > 0;
}

module.exports = { waitsForADate };
