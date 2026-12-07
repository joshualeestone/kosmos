'use strict';
/**
 * kosmos#10274: when Kosmos first saw each file in a project's folder, so the project tile's "newest ten" can be the
 * ten that came in most recently.
 *
 * Why: the tile was the ten newest by modified time, and a file copied or unpacked into the folder keeps its source's
 * old modified time, so a file that arrived a minute ago could sit below the ten with nothing on the tile to say so
 * (its door reads "View All" with no count, #3306). No file time on a Mac tells that copy from an old file (measured on
 * the card: change times move in bulk sweeps and on Open; creation time is pulled back with the modified time).
 *
 * How: one small JSON file per project, { v, base, seen: { name: ms } }. A name the record has not seen is stamped
 * with the listing's time; on a project's first listing every file gets that one stamp (`base`), so the first order
 * is exactly the modified-time order it always was.
 *
 * 🛑 IT ONLY ORDERS. The rows and the total come from the walk alone; this never adds or hides a file. Any trouble with
 * the record (missing, unreadable, wrong shape, too big, a failed save) returns null, and the list keeps its
 * modified-time order for that listing. Never throws.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const VERSION = 1;
/* A record past this many names is not trusted: the walk lists at most a top level plus LIST_MAX_SCAN (2000) below,
   so a record this large is not one this module made, and the list falls back to its old order. */
const MAX_NAMES = 20000;

function dir() { return path.join(store.ROOT, 'firstseen'); }
function fileFor(projectId) { return path.join(dir(), store.safeKey(String(projectId)) + '.json'); }

/* The record as read, or null when there is none or it cannot be trusted. Kept in memory per project and read again
   only when its file's size or time changed, so a tile poll that finds nothing new costs one stat. */
const cache = new Map();
function readRecord(projectId) {
  const file = fileFor(projectId);
  let st;
  try { st = fs.statSync(file); } catch (e) { return e && e.code === 'ENOENT' ? { missing: true } : null; }
  const key = st.size + ':' + st.mtimeMs;
  const hit = cache.get(projectId);
  if (hit && hit.key === key) return hit.rec;
  let rec = null;
  try {
    const got = JSON.parse(fs.readFileSync(file, 'utf8'));
    const ok = got && typeof got === 'object' && got.v === VERSION && Number.isFinite(got.base)
      && got.seen && typeof got.seen === 'object' && !Array.isArray(got.seen);
    if (ok) {
      const seen = new Map();
      for (const [name, t] of Object.entries(got.seen)) if (Number.isFinite(t)) seen.set(name, t);
      if (seen.size <= MAX_NAMES) rec = { base: got.base, seen };
    }
  } catch { rec = null; }
  cache.set(projectId, { key, rec });
  return rec;
}

function save(projectId, rec) {
  const file = fileFor(projectId);
  const body = JSON.stringify({ v: VERSION, base: rec.base, seen: Object.fromEntries(rec.seen) });
  fs.mkdirSync(dir(), { recursive: true });
  require('./securewrite').writeSecret(file, body, 0o600, { atomicOnly: true });
  cache.delete(projectId);   // the next read takes the file as written
}

/**
 * The first-seen time of each of `names` (a Map name -> ms), stamping any name not yet recorded with `now`, or null
 * when the record cannot be used. `complete` is true only when the walk read the whole folder: only then are names
 * that are gone dropped from the record, so a walk cut short by its budget never forgets a file.
 */
function stamp(projectId, names, { complete = false, now = Date.now() } = {}) {
  try {
    if (projectId == null || projectId === '') return null;
    const read = readRecord(projectId);
    if (!read) return null;   // present but not trustworthy: the old order, and the file is left for a person to see
    let changed = false;
    // A copy, so a save that fails leaves the cached record as it is on disk.
    let rec = read.missing ? null : { base: read.base, seen: new Map(read.seen) };
    if (!rec) { rec = { base: now, seen: new Map() }; changed = true; }
    const first = changed;   // a project's first listing: everything shares the one base stamp
    const here = new Set(names);
    for (const name of here) {
      if (!rec.seen.has(name)) { rec.seen.set(name, first ? rec.base : now); changed = true; }
    }
    if (complete) {
      for (const name of [...rec.seen.keys()]) if (!here.has(name)) { rec.seen.delete(name); changed = true; }
    }
    if (rec.seen.size > MAX_NAMES) return null;
    if (changed) {
      try { save(projectId, rec); } catch { return null; }
    }
    const out = new Map();
    for (const name of here) out.set(name, rec.seen.get(name));
    return out;
  } catch {
    return null;
  }
}

function _resetForTest() { cache.clear(); }

module.exports = { stamp, fileFor, MAX_NAMES, _resetForTest };
