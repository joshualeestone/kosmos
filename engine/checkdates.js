'use strict';
/**
 * kosmos#9513: a task whose every open done-when check cannot be looked at before a date that has not come.
 *
 * A check is words (tasks.doneWhen), so its date is read only when the words BEGIN with one that says "not before":
 *   2026-12-05: the export still runs          on 2026-12-05 the export runs
 *   after 2026-12-05 nobody has asked for it   from / not before / no earlier than / check on / recheck on 2026-12-05 ...
 * A deadline ("by 2026-12-05", "before", "until") is work to do NOW, and a date anywhere later in the words is only a
 * mention, so neither counts. Anything not recognised counts as open work, as before: a nudge too many, never one too few.
 */
const { localStamp, dayPassed } = require('./localstamp');

const NOT_BEFORE = /^(?:(on|after|from|not before|no earlier than|starting|check(?: again)? on|re-?check on)\s+)?(\d{4}-\d\d-\d\d)(?![\d-])/i;

/** The day (YYYY-MM-DD) a check says it waits for, with whether that day itself is too early; null when it says none. */
function notBefore(words) {
  const m = NOT_BEFORE.exec(String(words == null ? '' : words).trim());
  if (!m) return null;
  const d = new Date(m[2] + 'T12:00:00Z');
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== m[2]) return null;   // 2026-02-30 is no day
  return { day: m[2], after: /^after$/i.test(m[1] || '') };
}

/** Is that day still to come on this computer's calendar? */
function stillToCome(words, now = Date.now()) {
  const at = notBefore(words);
  if (!at) return false;
  if (at.after) return !dayPassed(at.day, now);
  const today = localStamp(now);
  return today !== null && at.day > today.slice(0, 10);
}

/** Every check is reported met (or its unmet part went to another task) or waits for a day to come, and at least one waits. */
function waitsForADate(t, now = Date.now()) {
  const checks = t && Array.isArray(t.doneWhen) ? t.doneWhen : [];
  if (!checks.length) return false;
  const results = require('./tasks').checkResultsOf(t) || [];
  let waiting = 0;
  for (let i = 0; i < checks.length; i += 1) {
    const r = results[i];
    if (r && (r.met === true || r.movedTo)) continue;
    // A report of unmet is work left, whatever the words begin with, unless its day is still to come.
    if (!stillToCome(checks[i], now)) return false;
    waiting += 1;
  }
  return waiting > 0;
}

module.exports = { waitsForADate };
