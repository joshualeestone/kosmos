'use strict';
/* kosmos#11035 slice 1: a room's pinned posts.

   A room keeps up to MAX_PINS pins, each under a short kind word (KIND, default DEFAULT_KIND). A pin names a post by
   its id; a new pin of the same kind replaces the old one. The post itself stays where it is, in the room's one
   append-only log (engine/messages.js), so the pin holds only the id, who set it and when.

   The file is ROOT/roompins.json, { [projectId]: { [kind]: { id, by, setAt } } }, read and written the way
   roomarchive.json is: null-prototype tables, an atomic write, a file that does not parse copied aside by a writer. */
const fs = require('fs');
const path = require('path');
const store = require('./store');

const MAX_PINS = 5;
const KIND = /^[a-z0-9][a-z0-9-]{0,31}$/;
const DEFAULT_KIND = 'status';
const POST_ID = /^m[1-9]\d{0,11}$/;   // server.js ROOM_POST_ID
const BY_MAX = 80;

function fileFor() { return path.join(store.ROOT, 'roompins.json'); }
const SET_ASIDE = Symbol('setAside');

function cleanPin(p) {
  if (!p || typeof p !== 'object') return null;
  if (typeof p.id !== 'string' || !POST_ID.test(p.id)) return null;
  return {
    id: p.id,
    by: typeof p.by === 'string' ? p.by.slice(0, BY_MAX) : '',
    setAt: typeof p.setAt === 'string' ? p.setAt : null,
  };
}

/* A reader gets an empty table for a file that is missing, unreadable or unparseable (a room then reads as unpinned,
   exactly as before this feature). With { strict: true } (the writers): an unreadable file throws, so nothing changes;
   one that does not parse is copied to roompins.json.broken-<time> and replaced by the write. A pin that does not
   read cleanly is left out, and so is dropped by the next write. */
function readAll({ strict = false, now = Date.now() } = {}) {
  const out = Object.create(null);
  try {
    let raw;
    try { raw = fs.readFileSync(fileFor(), 'utf8'); } catch (err) { if (err && err.code === 'ENOENT') return out; throw err; }
    let got;
    try {
      got = JSON.parse(raw);
      if (!got || typeof got !== 'object' || Array.isArray(got)) throw new Error('roompins.json is not a table');
    } catch (err) {
      if (strict) { fs.copyFileSync(fileFor(), fileFor() + '.broken-' + now); out[SET_ASIDE] = true; return out; }
      throw err;
    }
    for (const project of Object.keys(got)) {
      const kinds = got[project];
      if (!kinds || typeof kinds !== 'object' || Array.isArray(kinds)) continue;
      const room = Object.create(null);
      for (const kind of Object.keys(kinds)) {
        if (!KIND.test(kind)) continue;
        const p = cleanPin(kinds[kind]);
        if (p) room[kind] = p;
      }
      if (Object.keys(room).length) out[project] = room;
    }
  } catch (err) { if (strict) throw err; }
  return out;
}

function writeAll(all) {
  const file = fileFor();
  const keys = Object.keys(all);
  if (!keys.length) { fs.rmSync(file, { force: true }); return; }
  const kept = Object.create(null);
  for (const k of keys) kept[k] = all[k];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  require('./securewrite').writeSecret(file, JSON.stringify(kept), 0o600, { atomicOnly: true });
}

/** The room's pins, oldest set first: [{ kind, id, by, setAt }]. Never throws. */
function pinsFor(projectId) {
  const room = readAll()[String(projectId)];
  if (!room) return [];
  return Object.keys(room)
    .map((kind) => ({ kind, ...room[kind] }))
    .sort((a, b) => String(a.setAt || '').localeCompare(String(b.setAt || '')) || a.kind.localeCompare(b.kind));
}

/* Pin post `id` under `kind` (DEFAULT_KIND when empty), set by `by`. Returns { ok, pin, replaced } with replaced the
   pin it took the place of (or null), or { ok: false, because }. Checks only the shapes: the caller checks that the
   post is in this room. Throws when the file is there but cannot be read (the route answers 503, nothing changed). */
function setPin(projectId, { kind, id, by } = {}, now = Date.now()) {
  const k = kind === undefined || kind === null || kind === '' ? DEFAULT_KIND : kind;
  if (typeof k !== 'string' || !KIND.test(k)) {
    return { ok: false, because: 'a pin kind is a short word: lower-case letters, digits and dashes, up to 32' };
  }
  if (typeof id !== 'string' || !POST_ID.test(id)) return { ok: false, because: 'that is not a post id (they look like m123)' };
  // Read, change and write in one synchronous turn: only the board process writes this file.
  const all = readAll({ strict: true, now });
  const key = String(projectId);
  const room = all[key] || Object.create(null);
  // Pinning the same post again under its kind replaces nothing (a retried or folded post --pin does this).
  const replaced = room[k] && room[k].id !== id ? { kind: k, ...room[k] } : null;
  if (!room[k] && Object.keys(room).length >= MAX_PINS) {
    return { ok: false, because: `this room already has ${MAX_PINS} pins; unpin one first` };
  }
  room[k] = { id, by: typeof by === 'string' ? by.slice(0, BY_MAX) : '', setAt: new Date(now).toISOString() };
  all[key] = room;
  writeAll(all);
  return { ok: true, pin: { kind: k, ...room[k] }, replaced };
}

/** Remove the room's pin of `kind`. Returns { ok, cleared } (cleared false when there was none), or { ok: false, because }. */
function clearPin(projectId, kind) {
  if (typeof kind !== 'string' || !KIND.test(kind)) {
    return { ok: false, because: 'a pin kind is a short word: lower-case letters, digits and dashes, up to 32' };
  }
  const all = readAll({ strict: true });
  const key = String(projectId);
  const room = all[key];
  const had = !!(room && Object.prototype.hasOwnProperty.call(room, kind));
  if (had) {
    delete room[kind];
    if (!Object.keys(room).length) delete all[key];
  }
  if (had || all[SET_ASIDE]) writeAll(all);
  return { ok: true, cleared: had };
}

/** Every pin of a removed project goes, since a freed project id is reused. */
function clearProject(projectId) {
  const all = readAll({ strict: true });
  const key = String(projectId);
  const had = Object.prototype.hasOwnProperty.call(all, key);
  if (had) delete all[key];
  if (had || all[SET_ASIDE]) writeAll(all);
  return { ok: true, cleared: had };
}

module.exports = { MAX_PINS, KIND, DEFAULT_KIND, fileFor, readAll, pinsFor, setPin, clearPin, clearProject };
