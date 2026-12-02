'use strict';
/**
 * kosmos#9697: whether the iPhone's New chat list switch (Settings) came through an update. After updating to TestFlight
 * 79 Josh's switch read off although he had turned it on in build 78, and no record could say whether the update lost
 * the stored value. The phone keeps its own note of the last value it saw (written at each launch it can read storage
 * and at each change in Settings). At the first launch of a new build it compares that note with what is stored now and
 * sends, once per build and until a board accepts it: the version, `value` (stored now: on, off, or unset when never
 * touched) and `prev` (the note: on, off or unset, or none when there was no note). Only that, never a name or a word.
 *
 * So `prev` on with `value` off says the update lost a stored on (or, rarely, the person turned it off in a run that began
 * before the phone's first unlock, which does not move the note); `prev` none with `value` unset says the whole of the
 * app's preferences were gone (or the note's first build). Per build the board keeps the first report it was given and
 * when, the time of the latest, and how many.
 *
 * kosmos#9698: the first build carrying Board.newListOnce sets the switch on once on every phone, after its report. That
 * build's report shows the value from before, and from the next build a `prev` of on may be that once, not a choice.
 *
 * Read with GET /api/phone/list-switch, or from the file on this Mac (store.ROOT/phone-list-switch.json). Never throws
 * to a caller. A file that cannot be read reads as no builds with ok false and is never overwritten from that reading.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const MAX_BUILDS = 30;
const VALUES = ['on', 'off', 'unset'];
const PREVS = [...VALUES, 'none'];
// Digits and dots, with the build in brackets, as engine/chatopens.js: no room for a word.
const VERSION_RE = /^[0-9]{1,4}(\.[0-9]{1,4}){0,3} \([0-9]{1,8}\)$/;
const NOTE = 'Whether the iPhone New chat list switch came through an update. Per build, first is the report the phone made at its first launch of that build (at is when this board received it, which can be a later run): value is the switch as stored then (on, off, or unset when never touched), prev the last value the phone had seen before (none when it had no note). prev on with value off means the update lost a stored on. One build set the switch on once on every phone, just after its report (which shows the value from before), so from the build after it a prev of on may be that, not a choice. Definitions: engine/listswitch.js.';

const file = () => path.join(store.ROOT, 'phone-list-switch.json');

/** One report as kept, or { refused }. */
function clean(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { refused: 'not a report' };
  if (typeof body.app !== 'string' || !VERSION_RE.test(body.app)) return { refused: 'app must be a version with its build' };
  if (!VALUES.includes(body.value)) return { refused: 'value must be on, off or unset' };
  if (!PREVS.includes(body.prev)) return { refused: 'prev must be on, off, unset or none' };
  return { record: { app: body.app, value: body.value, prev: body.prev } };
}

const isTime = (t) => typeof t === 'string' && !Number.isNaN(Date.parse(t));

function cleanFirst(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  if (!VALUES.includes(s.value) || !PREVS.includes(s.prev) || !isTime(s.at)) return null;
  return { value: s.value, prev: s.prev, at: s.at };
}

function cleanBuild(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const first = cleanFirst(b.first);
  if (!first || !isTime(b.lastAt) || !Number.isInteger(b.reports) || b.reports < 1) return null;
  return { first, lastAt: b.lastAt, reports: b.reports };
}

/** { builds: { '<app>': { first: { value, prev, at }, lastAt, reports } }, ok }. No file is no builds. */
function read() {
  let raw;
  try { raw = fs.readFileSync(file(), 'utf8'); } catch (err) { return { builds: {}, ok: err.code === 'ENOENT' }; }
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v.builds !== 'object' || v.builds === null || Array.isArray(v.builds)) return { builds: {}, ok: false };
    const builds = {};
    for (const [app, b] of Object.entries(v.builds)) {
      const c = cleanBuild(b);
      if (c && VERSION_RE.test(app)) builds[app] = c;
    }
    return { builds, ok: true };
  } catch { return { builds: {}, ok: false }; }
}

/** Keeps one report under its build, with the board's own time. { ok } or { refused }. */
function add(body, now = new Date()) {
  const c = clean(body);
  if (c.refused) return c;
  const was = read();
  if (!was.ok) return { ok: false };
  const at = now.toISOString();
  const had = Object.prototype.hasOwnProperty.call(was.builds, c.record.app) ? was.builds[c.record.app] : null;
  // A second report for a build (a send whose answer was lost, so the phone sent it again) only counts: the first stays.
  was.builds[c.record.app] = had ? { first: had.first, lastAt: at, reports: had.reports + 1 }
    : { first: { value: c.record.value, prev: c.record.prev, at }, lastAt: at, reports: 1 };
  const kept = Object.entries(was.builds).sort((x, y) => Date.parse(y[1].lastAt) - Date.parse(x[1].lastAt)).slice(0, MAX_BUILDS);
  try {
    fs.mkdirSync(store.ROOT, { recursive: true });
    store.saveFlushed(file(), JSON.stringify({ builds: Object.fromEntries(kept) }));
  } catch (err) { console.warn('listswitch: could not keep a report:', err && err.code); return { ok: false }; }
  return { ok: true };
}

module.exports = { read, add, clean, file, MAX_BUILDS, VALUES, PREVS, NOTE };
