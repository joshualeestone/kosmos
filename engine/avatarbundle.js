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
 * WHAT. { pictures: { <file key>: { v, type, data } } }: the store's avatar file for each key (the one lookup,
 * store.avatarPathIn's rule), `v` its version exactly as status's avatarVer (mtime, rounded), `type` read from the
 * bytes (store.imageTypeOf, never the extension), `data` base64. Keyed by FILE KEY (store.safeKey of the agent's name),
 * not by name: the page uses a picture only for an agent that status says has one (hasAvatar) at this same version,
 * so a name status does not tie to its pane (a borrowed name: hasAvatar false) never gets one from here, which is the
 * individual route's borrowedName gate, kept.
 *
 * BOUNDS. A picture over PICTURE_MAX, or past TOTAL_MAX in all, or whose time is a whole second, is left out (the page
 * then fetches it the usual way).
 * The etag is computed from stats only, so a reload that changed nothing answers 304 without reading a picture.
 */
const fs = require('node:fs');
const crypto = require('node:crypto');
const store = require('./store');

const PICTURE_MAX = 512 * 1024;
const TOTAL_MAX = 4 * 1024 * 1024;
const FILE = /^([a-z0-9_-]+)\.(png|jpe?g|webp|gif)$/i;

/** [{ key, file, v, size }] for every key's picture, by the store's own lookup; [] when there is no folder. */
function entries(dir) {
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const keys = new Set();
  for (const n of names) { const m = FILE.exec(n); if (m && m[1] === m[1].toLowerCase()) keys.add(m[1]); }
  const out = [];
  for (const key of [...keys].sort()) {
    const f = store.avatarPathIn(dir, key);
    if (!f) continue;
    let st;
    try { st = fs.statSync(f); } catch { continue; }
    if (!st.isFile() || st.size === 0 || st.size > PICTURE_MAX) continue;
    const v = Math.round(st.mtimeMs);
    /* The single route's rule (kosmos#9672 review 4 there): a time that is a whole second may be shared by two saves on
       a disk that records only seconds, so that picture is never kept; here it is left out, and drawn from the route. */
    if (v <= 0 || v % 1000 === 0) continue;
    out.push({ key, file: f, v, size: st.size });
  }
  return out;
}

/** The validator for what bundle() would send now: from names, versions and sizes alone. */
function etagOf(list) {
  const h = crypto.createHash('sha256');
  for (const e of list) h.update(e.key + ':' + e.v + ':' + e.size + '\n');
  return '"av-' + h.digest('hex').slice(0, 32) + '"';
}

/**
 * { etag, list } now, then read(list) for the body. Split so the route can answer 304 before reading a picture.
 * read() leaves out a picture that cannot be read, is not an image by its bytes, or would pass TOTAL_MAX.
 */
function plan(dir) {
  const list = entries(dir || store.AVATARS);
  return { etag: etagOf(list), list };
}
function read(list) {
  const pictures = {};
  let total = 0;
  for (const e of list) {
    if (total + e.size > TOTAL_MAX) continue;
    let buf;
    try { buf = fs.readFileSync(e.file); } catch { continue; }
    if (buf.length === 0 || buf.length > PICTURE_MAX) continue;
    const type = store.imageTypeOf(buf);
    if (!type) continue;
    total += buf.length;
    pictures[e.key] = { v: e.v, type, data: buf.toString('base64') };
  }
  return { pictures };
}

module.exports = { plan, read, etagOf, PICTURE_MAX, TOTAL_MAX };
