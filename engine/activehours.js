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

/** A function giving the hour (0-23) and minute of a time on the clock of `tz`, or of this computer when `tz` is null
    or not a zone Intl knows. One formatter per reading, not one per message. */
function clockFor(tz) {
  let fmt = null;
  if (tz) { try { fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }); } catch { fmt = null; } }
  return (ms) => {
    if (fmt) {
      const parts = fmt.formatToParts(new Date(ms));
      const h = Number((parts.find((x) => x.type === 'hour') || {}).value);
      const m = Number((parts.find((x) => x.type === 'minute') || {}).value);
      if (Number.isInteger(h) && Number.isInteger(m)) return { h: h % 24, m };
    }
    const d = new Date(ms);
    return { h: d.getHours(), m: d.getMinutes() };
  };
}

function clockOf(ms, tz) { return clockFor(tz)(ms); }

/** The times (ms) the person wrote in the window, from both sources. `unreadable` counts what could not be read. */
function personTimes(now = Date.now()) {
  const since = now - WINDOW_MS;
  const times = [];
  let unreadable = 0;
  let dmFailed = false;
  let roomFailed = false;
  try {
    const dm = require('./chat').personWritesSince(since, now);
    if (dm === null) { unreadable += 1; dmFailed = true; } else { for (const t of dm.times) times.push(t); unreadable += dm.unreadable; }
  } catch { unreadable += 1; dmFailed = true; }
  try {
    // record(), not readLog(): an unreadable log answers ok:false with no rows, which must not read as no posts.
    const rec = require('./messages').record();
    if (!rec || rec.ok !== true) { unreadable += 1; roomFailed = true; }
    for (const r of (rec && Array.isArray(rec.rows) ? rec.rows : [])) {
      if (!r || r.kind !== 'post' || r.operator !== true) continue;
      const at = Date.parse(r.at);
      if (Number.isFinite(at) && at >= since && at <= now) times.push(at);
    }
  } catch { unreadable += 1; roomFailed = true; }
  // nothing: neither source could be read at all
  return { times, unreadable, nothing: dmFailed && roomFailed };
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

const MAX_JOIN = 2;        // two runs this many quiet hours apart or fewer may be joined into one
const MIN_HELD = 0.5;      // the ranges must hold at least this share of the messages, or there is no usual time

/**
 * The reading from a list of times: { enough, n, ranges, scattered, nowH, nowM, inside, tz }.
 * The busiest hours holding SHARE of the messages are kept (with any hour exactly as busy as the least busy one kept).
 * A single hour left out between two kept hours is joined in, so one quiet lunch does not split the day. While more than
 * MAX_RANGES runs remain, the two closest runs are joined if at most MAX_JOIN hours apart; otherwise the run holding the
 * fewest messages is dropped (a stray late message is not part of the usual day). If the ranges left hold less than
 * MIN_HELD of the messages, the person has no usual hours: `scattered`, no ranges.
 */
function readingOf(times, tz, now = Date.now()) {
  const clock = clockFor(tz);
  const n = times.length;
  const { h: nowH, m: nowM } = clock(now);
  const none = { enough: false, n, ranges: [], scattered: false, nowH, nowM, inside: null, tz };
  if (n < MIN_MESSAGES) return none;
  const hist = new Array(24).fill(0);
  for (const t of times) hist[clock(t).h] += 1;
  const order = hist.map((c, h) => [c, h]).filter(([c]) => c > 0).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
  const sel = new Array(24).fill(false);
  let got = 0;
  let last = null;
  for (const [c, h] of order) {
    // An hour as busy as the least busy hour already kept is kept too: which of two equal hours made the cut would
    // otherwise be decided by the hour's number (every hour equally busy would read as 12am to 8pm).
    if (got >= SHARE * n && c !== last) break;
    sel[h] = true; got += c; last = c;
  }
  const lone = [];
  for (let h = 0; h < 24; h += 1) if (!sel[h] && sel[(h + 23) % 24] && sel[(h + 1) % 24]) lone.push(h);
  for (const h of lone) sel[h] = true;
  const held = (run) => { let c = 0; for (let k = run[0]; k < run[1]; k += 1) c += hist[k % 24]; return c; };
  let runs = runsOf(sel);
  while (runs.length > MAX_RANGES) {
    let best = 0; let gap = Infinity;
    for (let i = 0; i < runs.length; i += 1) {
      const x = runs[i]; const y = runs[(i + 1) % runs.length];
      const g = ((y[0] - x[1]) % 24 + 24) % 24;
      if (g < gap) { gap = g; best = i; }
    }
    if (gap <= MAX_JOIN) {
      const x = runs[best]; const y = runs[(best + 1) % runs.length];
      for (let k = x[1]; k % 24 !== y[0] % 24; k += 1) sel[k % 24] = true;
    } else {
      // The fewest messages goes; of two equal runs, the shorter, then the later in the day.
      const drop = runs.slice().sort((x, y) => held(x) - held(y) || (x[1] - x[0]) - (y[1] - y[0]) || y[0] - x[0])[0];
      for (let k = drop[0]; k < drop[1]; k += 1) sel[k % 24] = false;
    }
    runs = runsOf(sel);
  }
  if (runs.reduce((c, r) => c + held(r), 0) < MIN_HELD * n) return { ...none, enough: true, scattered: true };
  return { enough: true, n, ranges: runs, scattered: false, nowH, nowM, inside: sel[nowH], tz };
}

function hourWord(h) {
  const x = ((h % 24) + 24) % 24;
  return (x % 12 === 0 ? 12 : x % 12) + (x < 12 ? 'am' : 'pm');
}

function nowWord(h, m) {
  return (h % 12 === 0 ? 12 : h % 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? 'am' : 'pm');
}

/** The paragraph `kosmos reply --status` prints. `partial`: some of their messages could not be read. */
function sentence(r, partial = false) {
  const days = Math.round(WINDOW_MS / 86400000);
  const msgs = r.n === 1 ? '1 message' : r.n + ' messages';
  const from = '(their time, from ' + msgs + ' in the last ' + days + ' days' + (partial ? '; some of their messages could not be read' : '') + ')';
  if (!r.enough) {
    return 'Kosmos cannot tell yet when your person usually writes (' + msgs + ' of theirs in the last ' + days + ' days'
      + (partial ? '; some of their messages could not be read' : '') + ').';
  }
  if (r.scattered) return 'Your person writes at scattered hours, with no usual time ' + from + '.';
  const now = 'It is ' + nowWord(r.nowH, r.nowM) + ' for them now';
  if (r.ranges.length === 1 && r.ranges[0][1] - r.ranges[0][0] >= 24) return 'Your person writes at any hour ' + from + '. ' + now + '.';
  const spans = r.ranges.map(([x, y]) => 'between ' + hourWord(x) + ' and ' + hourWord(y));
  const list = spans.length === 1 ? spans[0] : spans.slice(0, -1).join(', ') + ' and ' + spans[spans.length - 1];
  return 'Your person usually writes ' + list + ' ' + from + '. ' + now + ', ' + (r.inside ? 'inside' : 'outside') + ' those hours.'
    + ' A re-ask that can wait is best sent then (kosmos remind can wake you); never hold back an urgent message for it.';
}

/** The whole reading for now: { ok, reading, partial, text }, or { ok: false, text } when nothing could be read. */
function forStatus(now = Date.now()) {
  let settings = {};
  try { settings = require('./store').readSettings() || {}; } catch { settings = {}; }
  const tz = zoneOf(settings);
  const { times, unreadable, nothing } = personTimes(now);
  if (nothing) return { ok: false, text: 'Kosmos cannot tell right now when your person usually writes: their messages could not be read.' };
  const reading = readingOf(times, tz, now);
  return { ok: true, reading, partial: unreadable > 0, text: sentence(reading, unreadable > 0) };
}

module.exports = { WINDOW_MS, MIN_MESSAGES, SHARE, MAX_RANGES, MAX_JOIN, MIN_HELD, clockOf, personTimes, readingOf, sentence, forStatus, hourWord };
