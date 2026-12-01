'use strict';
/**
 * kosmos#9655 slice B: when Kosmos (this board) was not running, so a repeating task's missed run can say that Kosmos was
 * off at the time it was due, rather than only that it did not happen (the card's weakest premise: a missed run is not
 * always the agent's).
 *
 * The board beats once a minute into store.ROOT/board-up.json (lastBeatAt). At each start and at each beat, a gap since the
 * last beat of more than GAP_MS is kept as one down time { from: the last beat, to: now }: a stop shows at the next start,
 * and a sleep the board process survived shows at the first beat after it. Its own file, not restartnote's
 * board-alive.json: `kosmos stop` removes that one on purpose (a deliberate stop makes no restart note), and a deliberate
 * stop is still time Kosmos was not running.
 *
 * What a down time means, and does not: the board was not running, so it neither told nor nudged anybody. It does not mean
 * the computer was off, nor that an agent could not have run the task by itself. A down time can start up to a minute
 * late (it starts at the last beat).
 *
 * Kept: the last KEEP_MS (90 days), at most MAX entries. Never throws to a caller given a real time (the default). A damaged file reads as no down times,
 * and the next beat or start replaces it with a fresh record (its down times are lost, which only drops the clause from
 * the sentence). A file it cannot open (permissions, a disk error) is left alone.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const BEAT_MS = 60 * 1000;
const GAP_MS = 3 * BEAT_MS;   // more than a couple of missed beats is a stop, not a slow minute
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
const MAX = 200;

const file = () => path.join(store.ROOT, 'board-up.json');
let cache = null;   // downs(), below; cleared when a down time is kept

const iso = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/* { rec } as kept; { rec: null } when the file is there but is not a record (damaged); { failed: true } when it could not be
   read at all (a permission or disk error, which may pass, so a beat or start keeps its hands off it). No file is an empty
   record. */
function load() {
  let raw;
  try { raw = fs.readFileSync(file(), 'utf8'); } catch (err) { return err && err.code === 'ENOENT' ? { rec: { lastBeatAt: null, downs: [] } } : { failed: true }; }
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { rec: null };
    const downs = (Array.isArray(v.downs) ? v.downs : []).filter((d) => d && iso(d.from) && iso(d.to) && Date.parse(d.to) > Date.parse(d.from));
    return { rec: { lastBeatAt: iso(v.lastBeatAt) ? v.lastBeatAt : null, downs } };
  } catch { return { rec: null }; }
}

/** { lastBeatAt, downs: [{ from, to }] } as kept, or null when the file is there but unreadable. No file is an empty record. */
function read() {
  const l = load();
  return l.failed ? null : l.rec;
}

function write(rec) {
  try {
    fs.mkdirSync(store.ROOT, { recursive: true });
    store.saveFlushed(file(), JSON.stringify(rec));
    return true;
  } catch { return false; }
}

function pruned(downs, now) {
  return downs.filter((d) => now - Date.parse(d.to) <= KEEP_MS).slice(-MAX);
}

/* The record after a beat or a start at `now`: the time since the last beat, if long enough, kept as one down time. */
function stepped(rec, now) {
  let added = null;
  const last = Date.parse(rec.lastBeatAt || '');
  if (Number.isFinite(last) && now - last > GAP_MS) added = { from: rec.lastBeatAt, to: new Date(now).toISOString() };
  const downs = pruned(added ? rec.downs.concat([added]) : rec.downs, now);
  return { added, rec: { lastBeatAt: new Date(now).toISOString(), downs } };
}

/** At the board's start. Returns the down time it kept, or null. */
function atStart(now = Date.now()) {
  const l = load();
  if (l.failed) return null;
  const next = stepped(l.rec || { lastBeatAt: null, downs: [] }, now);
  write(next.rec);
  cache = null;
  return next.added;
}

/** The once-a-minute beat. Like a start, it replaces a damaged record, so a board that runs for weeks keeps beating. */
function beat(now = Date.now()) {
  const l = load();
  if (l.failed) return false;
  const next = stepped(l.rec || { lastBeatAt: null, downs: [] }, now);
  if (next.added) cache = null;
  return write(next.rec);
}

/** Start the beat. The timer does not hold the process open. */
function startBeating() {
  const t = setInterval(() => { beat(); }, BEAT_MS);
  if (t.unref) t.unref();
  return t;
}

/* The down times, read at most once a minute (the task routes ask once per task). */
function downs(now = Date.now()) {
  if (cache && now - cache.at < BEAT_MS && now >= cache.at) return cache.list;
  const rec = read();
  const list = rec ? rec.downs.map((d) => ({ from: Date.parse(d.from), to: Date.parse(d.to) })) : [];
  cache = { at: now, list };
  return list;
}

/** Whether Kosmos was not running at `ms`, by the down times given (ms pairs, as downs() returns). */
function wasDown(ms, list) {
  return (list || []).some((d) => ms >= d.from && ms <= d.to);
}

module.exports = { read, atStart, beat, startBeating, downs, wasDown, file, BEAT_MS, GAP_MS, KEEP_MS, MAX };
