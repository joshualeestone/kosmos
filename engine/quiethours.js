'use strict';
/**
 * kosmos#11233 slice 2: the person's quiet hours. A setting in the board's settings.json, `quietHours`: null (off,
 * the default) or { from, to }, whole hours 0 to 23 on the person's clock (the settings `timezone`, else this
 * computer's zone). During them an agent's answer still lands in the conversation at once; only its phone push
 * (`replied`) waits until they end (engine/phonenotify.js). Not the company policy's quiet hours (#6239).
 */
const store = require('./store');

function validHour(h) { return Number.isInteger(h) && h >= 0 && h <= 23; }

/** null (off) or { from, to } with two different whole hours. */
function validSetting(v) {
  if (v === null) return true;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  return validHour(v.from) && validHour(v.to) && v.from !== v.to;
}

/** The stored setting, or null when it is off or not one we recognise. */
function settingFrom(s) {
  const v = s && s.quietHours;
  return v && validSetting(v) ? { from: v.from, to: v.to } : null;
}

function zoneOf(s) {
  const tz = s && typeof s.timezone === 'string' ? s.timezone : '';
  if (tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch { /* the computer's own */ } }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function clockIn(tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
  return (ms) => {
    const parts = f.formatToParts(new Date(ms));
    const get = (t) => Number((parts.find((p) => p.type === t) || {}).value);
    return { hour: get('hour') % 24, minute: get('minute') };
  };
}

function inside(q, h) { return q.from < q.to ? h >= q.from && h < q.to : h >= q.from || h < q.to; }

/** Whether `now` falls in the person's quiet hours, read from `s` (the settings; read here when not given). */
function quietNow(now = Date.now(), s = store.readSettings()) {
  const q = settingFrom(s);
  if (!q) return false;
  return inside(q, clockIn(zoneOf(s))(now).hour);
}

/** When the quiet hours that hold at `now` end (ms), or null when they do not hold: the first quarter hour after `now`
    whose hour on their clock is outside them. Every zone's offset is a whole number of quarter hours. */
function endsAt(now = Date.now(), s = store.readSettings()) {
  const q = settingFrom(s);
  if (!q) return null;
  const clock = clockIn(zoneOf(s));
  if (!inside(q, clock(now).hour)) return null;
  const QUARTER = 15 * 60000;
  for (let t = Math.floor(now / QUARTER) * QUARTER + QUARTER, i = 0; i < 4 * 49; t += QUARTER, i += 1) {
    const c = clock(t);
    if (!inside(q, c.hour)) return t;
  }
  return null;
}

function hourWord(h) { return (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? 'am' : 'pm'); }

// What happens at the end, said the same way by both sentences. "can go": a restart during quiet hours, or notices
// switched off meanwhile, drops the waiting notification (engine/phonenotify.js), so it is not promised.
const AT_THE_END = 'When quiet hours end, one notification can go, for the newest answer they have not answered, or seen on a Mac.';

/** The end instant `end` as an hour on the person's clock ('7am', '3:30am'). */
function wordAt(s, end) {
  const c = clockIn(zoneOf(s))(end);
  return c.minute === 0 ? hourWord(c.hour) : hourWord(c.hour).replace(/(am|pm)$/, ':' + String(c.minute).padStart(2, '0') + '$1');
}
function endWord(s, now) {
  const end = endsAt(now, s);
  return end === null ? null : wordAt(s, end);
}

/** kosmos#11233 slice 3: what `kosmos reply --status` adds while quiet hours hold, { until, text }, or null. */
function quietStatus(s = store.readSettings(), now = Date.now()) {
  const end = endsAt(now, s);
  if (end === null) return null;
  return { until: end, text: 'It is your person\'s quiet hours until ' + wordAt(s, end) + ' their time: a reply sent now reaches their conversation at once, but does not buzz their phone while quiet hours last. Only answers wait: a notice that you need them is not held for quiet hours.' + ' ' + AT_THE_END };
}

/** The sentence an agent is told when the push for its answer is held for quiet hours, or null when they do not hold
    at `now`. It names the end endsAt gives, so a night whose end hour a clock change skips names the hour after it. */
function heldSentence(s = store.readSettings(), now = Date.now()) {
  const word = endWord(s, now);
  if (word === null) return null;
  return 'It is your person\'s quiet hours until ' + word + ' their time, so their phone is not buzzed for it now.' + ' ' + AT_THE_END;
}

module.exports = { validSetting, settingFrom, quietNow, endsAt, hourWord, heldSentence, quietStatus };
