'use strict';
/**
 * kosmos#10274: when Kosmos first saw each file in a project's folder, so the project tile's "newest ten" includes a
 * file that just came in.
 *
 * Why: the tile was the ten newest by modified time, and a file copied or unpacked into the folder keeps its source's
 * old modified time, so a file that arrived a minute ago could sit below the ten with nothing on the tile to say so
 * (its door reads "View All" with no count, #3306). No file time on a Mac tells that copy from an old file (measured on
 * the card: change times move in bulk sweeps and on Open; creation time is pulled back with the modified time).
 *
 * How: one small JSON file per project, { v, root, dirs, seen: { name: ms } }. `root` is the folder's real
 * path: a project pointed at another folder (or its folder renamed) starts again as a first look, since its names are
 * new. The tile sorts on the later of a file's first-seen time and its modified time (projects.listFiles), so a stamp
 * of 0 means "its modified time, as before".
 *   - A name not yet recorded, in a folder read in full on the last saved look (`dirs`), came in since that look, so
 *     it is stamped with the time of the look that found it (Splinter's ruling on the card: "stamped when a listing
 *     runs"). When nobody looked for a while, that is later than it arrived, so it sits above files edited in the gap;
 *     the other choice, the earlier look's time, would hide it again behind ten edits, which is the card's bug.
 *     Anywhere else (a project's first look, a folder reached for the first time because the walk's budget or depth
 *     now reaches it, a folder that could not be read before) it is stamped 0, so files that were simply never looked
 *     at do not crowd the tile as new.
 *   - A recorded name is dropped when its folder was read in full this time and the name was not in it, or when a
 *     folder above it was read in full and the subfolder on its path was not there (deleted, renamed, or made a
 *     scratch name), or when it is stamped 0 and was not listed this time (it would be stamped 0 again if it came
 *     back), so names do not pile up. A record still past MAX_NAMES (a top level of that many files) is not kept.
 *
 * 🛑 IT ONLY ORDERS. The rows and the total come from the walk alone; this never adds or hides a file. Any trouble with
 * the record returns null, and the list keeps its modified-time order for that listing: a record file that cannot be
 * stat'd or read, a failed save, a record still too big after pruning. A record whose contents cannot be used (not
 * JSON, another version, wrong shape, too big) is started again as a first look, so the fallback lasts one listing,
 * not for good. Never throws.
 *
 * A stamp ahead of the clock (a clock that ran fast and was set back) is pulled back to now and saved, so it does not
 * sit above every real edit until the clock catches up. A record file that exists but cannot be read (a busy or
 * locked file, out of file handles) returns null for that look and is left as it is; only contents that read but
 * cannot be used are started again.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const VERSION = 4;
/* A backstop, not a rule of the walk: names are dropped as their folders are read, so a record this large means
   something is wrong with it, and the list falls back to its old order rather than keep a record this big. */
const MAX_NAMES = 20000;

function dir() { return path.join(store.ROOT, 'firstseen'); }
function fileFor(projectId) { return path.join(dir(), store.safeKey(String(projectId)) + '.json'); }
/* The folder a listed name sits in, as listFiles names folders: '' for the top, 'a/b' below (always '/'). */
function folderOf(name) { const i = name.lastIndexOf('/'); return i < 0 ? '' : name.slice(0, i); }

/* True when a folder above `name` was read in full and the next subfolder on its path was not among its entries. */
function folderGone(name, full, met) {
  const parts = name.split('/');
  let above = '';
  for (let i = 0; i < parts.length - 1; i++) {
    const sub = above ? above + '/' + parts[i] : parts[i];
    if (full.has(above) && !met.has(sub)) return true;
    above = sub;
  }
  return false;
}

/* The record as read, or { missing: true }, or null when it cannot be trusted. Kept in memory per project and read
   again only when its file changed (inode, size or time), so a tile poll that finds nothing new costs one stat. */
const cache = new Map();
function readRecord(projectId) {
  const file = fileFor(projectId);
  let st;
  try { st = fs.statSync(file); } catch (e) { return e && e.code === 'ENOENT' ? { missing: true } : null; }
  const key = st.ino + ':' + st.size + ':' + st.mtimeMs;
  const hit = cache.get(projectId);
  if (hit && hit.key === key) return hit.rec;
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }   // a failed read: this look only, left as it is
  let rec = { missing: true };   // unusable content: start again as a first look
  try {
    const got = JSON.parse(text);
    const ok = got && typeof got === 'object' && got.v === VERSION && typeof got.root === 'string' && Array.isArray(got.dirs)
      && got.seen && typeof got.seen === 'object' && !Array.isArray(got.seen);
    if (ok) {
      const seen = new Map();
      for (const [name, t] of Object.entries(got.seen)) if (Number.isFinite(t)) seen.set(name, t);
      const dirs = new Set(got.dirs.filter((d) => typeof d === 'string'));
      if (seen.size <= MAX_NAMES) rec = { root: got.root, dirs, seen };
    }
  } catch { rec = { missing: true }; }
  cache.set(projectId, { key, rec });
  return rec;
}

function save(projectId, rec) {
  const file = fileFor(projectId);
  const body = JSON.stringify({ v: VERSION, root: rec.root, dirs: [...rec.dirs], seen: Object.fromEntries(rec.seen) });
  fs.mkdirSync(dir(), { recursive: true });
  require('./securewrite').writeSecret(file, body, 0o600, { atomicOnly: true });
  cache.delete(projectId);   // the next read takes the file as written
}

/**
 * Each of `names`' first-seen time (a Map name -> ms, 0 for "not seen arrive"), or null when the record cannot be
 * used. `readInFull` lists the folders (listFiles' rel names, '' for the top) whose every entry this walk read;
 * `dirsSeen` every subfolder entry it met; `root` the folder's real path; `now` the time taken BEFORE the walk, so a
 * file that lands mid-walk in a folder already read is stamped after it at the next look.
 */
function stamp(projectId, names, { readInFull = [], dirsSeen = [], root = '', now = Date.now() } = {}) {
  try {
    if (projectId == null || projectId === '') return null;
    const read = readRecord(projectId);
    if (!read) return null;   // present but not trustworthy: the old order, and the file is left for a person to see
    // A copy, so a save that fails leaves the cached record as it is on disk.
    // Another folder (repointed, or renamed) is a first look: the old names say nothing about this one.
    const fresh = read.missing || read.root !== String(root);
    const rec = fresh ? { root: String(root), dirs: new Set(), seen: new Map() }
      : { root: read.root, dirs: new Set(read.dirs), seen: new Map(read.seen) };
    let changed = fresh;
    const here = new Set(names);
    for (const name of here) {
      if (rec.seen.has(name)) {
        if (rec.seen.get(name) > now) { rec.seen.set(name, now); changed = true; }   // never above the clock
        continue;
      }
      rec.seen.set(name, rec.dirs.has(folderOf(name)) ? now : 0);
      changed = true;
    }
    const full = new Set(readInFull);
    const met = new Set(dirsSeen);
    for (const name of [...rec.seen.keys()]) {
      if (here.has(name)) continue;
      if (rec.seen.get(name) === 0 || full.has(folderOf(name)) || folderGone(name, full, met)) { rec.seen.delete(name); changed = true; }
    }
    if (full.size !== rec.dirs.size || [...full].some((d) => !rec.dirs.has(d))) { rec.dirs = full; changed = true; }
    if (rec.seen.size > MAX_NAMES) return null;
    if (changed) {
      const out = new Map();
      for (const name of here) out.set(name, rec.seen.get(name));
      try { save(projectId, rec); } catch { return null; }
      return out;
    }
    const out = new Map();
    for (const name of here) out.set(name, rec.seen.get(name));
    return out;
  } catch {
    return null;
  }
}

/* kosmos#10274: a removed project's record goes with it. A project made again under the same name gets the same id,
   and would otherwise start from the old project's names. */
function removeProject(projectId) {
  cache.delete(projectId);
  try { fs.unlinkSync(fileFor(projectId)); } catch { /* none, or already gone */ }
}

function _resetForTest() { cache.clear(); }

module.exports = { stamp, removeProject, fileFor, MAX_NAMES, _resetForTest };
