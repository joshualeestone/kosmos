'use strict';
/**
 * kosmos#11233: when the person usually writes, read from what this board already keeps, for `kosmos reply --status`.
 *
 * An agent deciding when to send a non-urgent follow-up had nothing but a guess. This gives it a plain reading: the
 * hours, on the person's own clock, in which the person wrote over the last 14 days.
 *
 * What it reads, and only this (nothing new is recorded, nothing leaves the board):
 *  - the person's own messages in every agent's direct conversation (rows with no `from`, not `automatic`: a line
 *    Kosmos sent for them is not their word), through chat.personWritesSince;
 *  - the person's own posts in project rooms (messages.jsonl rows `kind: 'post'`, `operator: true`).
 * Not read: when they OPENED a conversation. The board keeps only the last open of each (dm-seen.json is overwritten),
 * so a history of opens would need Kosmos to start recording one, which the card rules out. The words say "writes",
 * because that is what is measured.
 *
 * The clock is the board's `timezone` setting (the Settings page sets it from the browser), else this computer's zone.
 */
const WINDOW_MS = 14 * 86400000;
const MIN_MESSAGES = 10;      // fewer than this in the window: no reading, never a guess
const SHARE = 0.8;            // the busiest hours holding this share of the messages
const MAX_RANGES = 3;

function zoneOf(settings) {
  const tz = settings && typeof settings.timezone === 'string' ? settings.timezone : '';
  if (tz && require('./messages').validTimeZone(tz)) return tz;
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
}

/** The hour (0-23) and minute of `ms` on the clock of `tz` (null: this computer's). */
function clockOf(ms, tz) {
  if (tz) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(ms));
      const h = Number((parts.find((p) => p.type === 'hour') || {}).value);
      const m = Number((parts.find((p) => p.type === 'minute') || {}).value);
      if (Number.isInteger(h) && Number.isInteger(m)) return { h: h % 24, m };
    } catch { /* falls through to this computer's clock */ }
  }
  const d = new Date(ms);
  return { h: d.getHours(), m: d.getMinutes() };
}

/** The times (ms) the person wrote in the window, from both sources. `unreadable` counts sources that could not be read. */
function personTimes(now = Date.now()) {
  const since = now - WINDOW_MS;
  const times = [];
  let unreadable = 0;
  try {
    const dm = require('./chat').personWritesSince(since, now);
    if (dm === null) unreadable += 1; else times.push(...dm.times), unreadable += dm.unreadable;
  } catch { unreadable += 1; }
  try {
    for (const r of require('./messages').readLog()) {
      if (!r || r.kind !== 'post' || r.operator !== true) continue;
      const at = Date.parse(r.at);
      if (Number.isFinite(at) && at >= since && at <= now) times.push(at);
    }
  } catch { unreadable += 1; }
  return { times, unreadable };
}

/** Circular runs of selected hours, as [start, endExclusive] pairs (end may pass 24 for a run over midnight). */
function runsOf(sel) {
  if (sel.every(Boolean)) return [[0, 24]];
  const runs = [];
  let start = sel.findIndex((v, i) => v && !sel[(i + 23) % 24]);
  if (start < 0) return runs;
  for (let k = 0; k < 24; k += 1) {
    const h = (start + k) % 24;
    if (sel[h] && !sel[(h + 23) % 24]) {
      let len = 0;
      while (len < 24 && sel[(h + len) % 24]) len += 1;
      runs.push([h, h + len]);
    }
  }
  return runs.sort((a, b) => a[0] - b[0]);
}

/**
 * The reading from a list of times: { enough, n, ranges, nowH, nowM, inside, tz }.
 * The busiest hours holding SHARE of the messages are kept (with any hour exactly as busy as the least busy one kept);
 * an empty hour between two kept hours is joined in (one
 * quiet lunch does not split the day); then the two closest runs are joined until at most MAX_RANGES remain.
 */
function readingOf(times, tz, now = Date.now()) {
  const n = times.length;
  const { h: nowH, m: nowM } = clockOf(now, tz);
  if (n < MIN_MESSAGES) return { enough: false, n, ranges: [], nowH, nowM, inside: null, tz };
  const hist = new Array(24).fill(0);
  for (const t of times) hist[clockOf(t, tz).h] += 1;
  const order = hist.map((c, h) => [c, h]).filter(([c]) => c > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const sel = new Array(24).fill(false);
  let got = 0;
  let last = null;
  for (const [c, h] of order) {
    // An hour as busy as the least busy hour already kept is kept too: which of two equal hours made the cut would
    // otherwise be decided by the hour's number (every hour equally busy would read as 12am to 8pm).
    if (got >= SHARE * n && c !== last) break;
    sel[h] = true; got += c; last = c;
  }
  for (let h = 0; h < 24; h += 1) if (!sel[h] && hist[h] === 0 && sel[(h + 23) % 24] && sel[(h + 1) % 24]) sel[h] = true;
  let runs = runsOf(sel);
  while (runs.length > MAX_RANGES) {
    let best = 0; let gap = Infinity;
    for (let i = 0; i < runs.length; i += 1) {
      const a = runs[i]; const b = runs[(i + 1) % runs.length];
      const g = ((b[0] - a[1]) % 24 + 24) % 24;
      if (g < gap) { gap = g; best = i; }
    }
    const a = runs[best]; const b = runs[(best + 1) % runs.length];
    for (let k = a[1]; k % 24 !== b[0] % 24; k += 1) sel[k % 24] = true;
    runs = runsOf(sel);
  }
  return { enough: true, n, ranges: runs, nowH, nowM, inside: sel[nowH], tz };
}

function hourWord(h) {
  const x = ((h % 24) + 24) % 24;
  return (x % 12 === 0 ? 12 : x % 12) + (x < 12 ? 'am' : 'pm');
}

function nowWord(h, m) {
  return (h % 12 === 0 ? 12 : h % 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? 'am' : 'pm');
}

/** The paragraph `kosmos reply --status` prints. */
function sentence(r) {
  const days = Math.round(WINDOW_MS / 86400000);
  const msgs = r.n === 1 ? '1 message' : r.n + ' messages';
  if (!r.enough) return 'Kosmos cannot tell yet when your person is usually around (' + msgs + ' of theirs in the last ' + days + ' days).';
  const now = 'It is ' + nowWord(r.nowH, r.nowM) + ' for them now';
  if (r.ranges.length === 1 && r.ranges[0][1] - r.ranges[0][0] >= 24) {
    return 'Your person writes at any hour (from ' + msgs + ' in the last ' + days + ' days, their time). ' + now + '.';
  }
  const spans = r.ranges.map(([a, b]) => 'between ' + hourWord(a) + ' and ' + hourWord(b));
  const list = spans.length === 1 ? spans[0] : spans.slice(0, -1).join(', ') + ' and ' + spans[spans.length - 1];
  return 'Your person usually writes ' + list + ' (their time, from ' + msgs + ' in the last ' + days + ' days). '
    + now + ', ' + (r.inside ? 'inside' : 'outside') + ' those hours.';
}

/** The whole reading for now: { ok, reading, text } or { ok: false } when nothing could be read. */
function forStatus(now = Date.now()) {
  let settings = {};
  try { settings = require('./store').readSettings() || {}; } catch { settings = {}; }
  const tz = zoneOf(settings);
  const { times, unreadable } = personTimes(now);
  if (!times.length && unreadable > 0) return { ok: false, text: 'Kosmos cannot tell right now when your person is usually around: their messages could not be read.' };
  const reading = readingOf(times, tz, now);
  return { ok: true, reading, text: sentence(reading) };
}

module.exports = { WINDOW_MS, MIN_MESSAGES, SHARE, MAX_RANGES, clockOf, personTimes, readingOf, sentence, forStatus, hourWord };
