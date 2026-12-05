'use strict';
/**
 * kosmos#9672 slice 2: every agent's picture in ONE answer, for the page's first paint.
 *
 * WHY. Through Kosmos+ the page talks HTTP/1.1, so a browser keeps six connections to the board, and every request is
 * one tunnel round trip (0.3 to 0.5 s, measured 12-01). On a cold load the 22 rail pictures queued in four or five
 * waves behind about forty start-up reads: the rail filled in 5.2 s at 300 ms latency, 5.8 s with the tunnel's
 * 3.7 MB/s (scratch-9672/timeline-main*.json). The bytes were not the cost (the same 2.3 s avatar phase with and
 * without the bandwidth cap); the round trips were. One request, sent with the first status poll, is one round trip.
 *
 * WHAT. { pictures: { <file key>: { v, type, data } } }, for every picture in the folder less removed agents' (`skip`,
 * server.js): each key's avatar file by the store's one rule (store.avatarFileIn, over ONE directory read), `v`
 * its version exactly as status's avatarVer (mtime, rounded), `type` read from the bytes (store.imageTypeOf, never the
 * extension), `data` base64. Keyed by FILE KEY (store.safeKey of the name), which is how the page looks it up.
 *
 * THE SINGLE ROUTE'S GATE, KEPT (review 1). GET /api/agent/<name>/avatar refuses a name a pane is borrowing, and every
 * name while the running agents cannot be read (server.js nameRefusal, which matches by safeKey, so a file key is a
 * name it answers for). `refuse(key)` is that same test, and a refused key is left out, so this answer never holds a picture the route would refuse. (The page
 * would not draw one anyway: status gives such a card hasAvatar false and version 0, and avatarSrc needs a version.)
 *
 * BOUNDS. A picture over PICTURE_MAX, or past TOTAL_MAX in all, or whose time is a whole second, is left out (the page
 * then fetches it the usual way). A removed agent's left-over picture is skipped, so it cannot crowd a live one out of the
 * cap. The etag is computed from stats only, so a reload that changed nothing answers 304 without
 * reading a picture; any change makes the next load fetch the whole answer again (one round trip, about 1.3 MB for 22
 * fitted pictures), which is the trade for one request instead of 22.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store');

const PICTURE_MAX = 512 * 1024;
const TOTAL_MAX = 4 * 1024 * 1024;
const FORMAT = 'avatars-v1 512k 4m';   // bump with any change to the answer's shape, bounds or gate

const FILE = /^([a-z0-9_-]+)\.(png|jpe?g|webp|gif)$/i;

/** [{ key, file, v, size }] for each key with a picture, less `skip` and refused keys; [] when there is no folder. */
function entries(dir, skip, refuse) {
  let files;
  try { files = fs.readdirSync(dir); } catch { return []; }
  const keys = new Set();
  for (const n of files) { const m = FILE.exec(n); if (m && m[1] === m[1].toLowerCase()) keys.add(m[1]); }
  const out = [];
  for (const key of [...keys].sort()) {
    if (skip && skip.has(key)) continue;
    let no = false;
    try { no = typeof refuse === 'function' && refuse(key) === true; } catch { no = true; }
    if (no) continue;
    const f = store.avatarFileIn(files, key);   // the store's one rule, over the one directory read
    if (!f) continue;
    const file = path.join(dir, f);
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    if (!st.isFile() || st.size === 0 || st.size > PICTURE_MAX) continue;
    const v = Math.round(st.mtimeMs);
    /* The single route's rule (kosmos#9672 review 4 there): a time that is a whole second may be shared by two saves on
       a disk that records only seconds, so that picture is never kept; here it is left out, and drawn from the route. */
    if (v <= 0 || v % 1000 === 0) continue;
    out.push({ key, file, v, size: st.size });
  }
  return out;
}

/** The validator for what bundle() would send now: from names, versions and sizes alone. */
function etagOf(list) {
  const h = crypto.createHash('sha256');
  h.update(FORMAT + '\n');   // review 3: a change of shape or rule is a new validator, never a 304 for the old body
  for (const e of list) h.update(e.key + ':' + e.v + ':' + e.size + '\n');
  return '"av-' + h.digest('hex').slice(0, 32) + '"';
}

/**
 * { etag, list } now, then read(list) for the body. Split so the route can answer 304 before reading a picture.
 * read() leaves out a picture that cannot be read, is not an image by its bytes, or would pass TOTAL_MAX.
 */
function plan({ dir, skip, refuse } = {}) {
  const list = entries(dir || store.AVATARS, skip, refuse);
  return { etag: etagOf(list), list };
}
function read(list) {
  const pictures = Object.create(null);   // review 3: a key like __proto__ is a key, not the prototype
  let total = 0;
  let incomplete = false;   // a read that failed for a passing reason (the route answers it; the answer is not stored)
  for (const e of list) {
    if (total + e.size > TOTAL_MAX) continue;
    let buf;
    try { buf = fs.readFileSync(e.file); } catch { incomplete = true; continue; }
    if (buf.length !== e.size) { incomplete = true; continue; }   // changed since plan(): its version is stale
    if (buf.length === 0 || buf.length > PICTURE_MAX) continue;
    const type = store.imageTypeOf(buf);
    if (!type) continue;
    total += buf.length;
    pictures[e.key] = { v: e.v, type, data: buf.toString('base64') };
  }
  return { pictures, incomplete };
}

module.exports = { plan, read, etagOf, PICTURE_MAX, TOTAL_MAX };
