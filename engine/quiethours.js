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

/** The sentence an agent is told when the push for its answer is held for quiet hours, or null when they are off. */
function heldSentence(s = store.readSettings()) {
  const q = settingFrom(s);
  if (!q) return null;
  return 'It is your person\'s quiet hours until ' + hourWord(q.to) + ' their time, so their phone is not buzzed for it now. When quiet hours end, one notification goes, for the newest answer from any agent.';
}

module.exports = { validSetting, settingFrom, quietNow, endsAt, hourWord, heldSentence };
