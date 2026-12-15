'use strict';
/* kosmos#11115 slice 1: the current decision in a direct conversation.

   A direct conversation (the person and ONE agent, engine/chat.js DIRECT) keeps at most one pin: one message marked as
   "the current decision". A newer pin replaces it. The person (on the page) and the agent (with its own token, in its
   own direct conversation only) may pin; the pin says who did.

   A direct row has no id: its `at` is its key (engine/chat.js reactDirect finds a row the same way), with `from` to
   tell the agent's rows ('<name>') from the person's (''). Two rows that match the same `at` are refused, rather than
   guessing which was meant. The pin keeps the row's first EXCERPT_MAX characters, taken when it is set, so the strip
   and the agent's read can show it even when the row is far back.

   The file is ROOT/chat-pins.json, { [agentKey]: { at, from, by, setAt, excerpt } }, read and written the way
   roompins.json is: null-prototype tables, an atomic write, a file that does not parse copied aside by a writer. */
const fs = require('fs');
const path = require('path');
const store = require('./store');

const EXCERPT_MAX = 280;
const BY_MAX = 80;
const AT_MAX = 64;

function fileFor() { return path.join(store.ROOT, 'chat-pins.json'); }
const SET_ASIDE = Symbol('setAside');

/* The first EXCERPT_MAX characters (code points, so an emoji is never cut in half). */
function excerptOf(text) {
  return Array.from(String(text == null ? '' : text).toWellFormed()).slice(0, EXCERPT_MAX).join('');
}

function cleanPin(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  if (typeof p.at !== 'string' || !p.at || p.at.length > AT_MAX) return null;
  return {
    at: p.at,
    from: typeof p.from === 'string' ? p.from.slice(0, BY_MAX) : '',
    by: typeof p.by === 'string' ? p.by.slice(0, BY_MAX) : '',
    setAt: typeof p.setAt === 'string' ? p.setAt : null,
    excerpt: typeof p.excerpt === 'string' ? excerptOf(p.excerpt) : '',
    // Whether the words were longer than the excerpt when pinned: readers say so, and the page reads the whole of them,
    // without guessing from the excerpt's length (a masked excerpt can be shorter). Absent only on a pin kept before.
    ...(typeof p.cut === 'boolean' ? { cut: p.cut } : {}),
  };
}

/* A reader gets an empty table for a file that is missing, unreadable or unparseable (every conversation then reads as
   unpinned, exactly as before this feature). With { strict: true } (the writers): an unreadable file throws, so nothing
   changes; one that does not parse is copied to chat-pins.json.broken-<time> and replaced by the write. A pin that does
   not read cleanly is left out, and so is dropped by the next write. */
function readAll({ strict = false, now = Date.now() } = {}) {
  const out = Object.create(null);
  try {
    let raw;
    try { raw = fs.readFileSync(fileFor(), 'utf8'); } catch (err) { if (err && err.code === 'ENOENT') return out; throw err; }
    let got;
    try {
      got = JSON.parse(raw);
      if (!got || typeof got !== 'object' || Array.isArray(got)) throw new Error('chat-pins.json is not a table');
    } catch (err) {
      if (strict) { fs.copyFileSync(fileFor(), fileFor() + '.broken-' + now); out[SET_ASIDE] = true; return out; }
      throw err;
    }
    for (const key of Object.keys(got)) {
      const p = cleanPin(got[key]);
      if (p) out[key] = p;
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

/** The conversation's pin, { at, from, by, setAt, excerpt }, or null. Never throws. */
function pinOf(agentKey) {
  const p = readAll()[String(agentKey)];
  return p ? { ...p } : null;
}

/* The rows of `messages` that `at` and `from` name. `from` undefined or null: any row at that time; '' the person's
   rows (no `from`); a name that agent's rows. Kosmos's own lines (kosmos: true) are never a decision. */
function hitsIn(messages, at, from) {
  const out = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || typeof m !== 'object' || m.at !== at || m.kosmos === true) continue;
    const rowFrom = typeof m.from === 'string' ? m.from : '';
    if (from !== undefined && from !== null && rowFrom !== from) continue;
    out.push(m);
  }
  return out;
}

/* The rows of the direct conversation `key` that `at` and `from` name: { status: 'ok', hits }, or status 'no-thread' or
   'unreadable' (hits empty). */
function rowsAt(key, at, from) {
  const chat = require('./chat');   // lazy: chat.js is large and requires much of the engine
  let thread;
  try { thread = chat.readThread(chat.DIRECT, key); } catch (err) {
    return { status: err && err.code === 'BAD_THREAD' ? 'no-thread' : 'unreadable', hits: [] };
  }
  let hits = hitsIn(thread.messages, at, from);
  if (!hits.length && thread.continues) {
    // kosmos#5841: a row older than the latest carried rows lives only in an earlier file. Pinning changes no row, so
    // one there may be pinned too. The first file that holds it decides (a carried overlap is a copy, not a second row).
    let earlier = [];
    try { earlier = chat.asideChain(chat.DIRECT, key, true, thread.continues, thread.projectBornAt) || []; } catch { earlier = []; }
    for (const part of earlier.slice().reverse()) {
      const got = hitsIn(part && part.messages, at, from);
      if (got.length) { hits = got; break; }
    }
  }
  return { status: 'ok', hits };
}

/* True only when the conversation was read and no longer holds the pinned row (a removed agent's name taken again by a
   new one, or a row gone some other way), so a reader leaves the pin out. A conversation that cannot be read answers
   false: the pin is shown rather than hidden on a guess. Reads only; the pin stays in the file. */
const GONE_SEEN = new Map();   // agentKey -> { sig, gone }: the last answer, for as long as the pin and the thread file are unchanged
function pinRowGone(agentKey, pin) {
  if (!pin || typeof pin.at !== 'string') return true;
  const key = String(agentKey);
  // Every thread poll and inbox read asks this, so the answer is kept while the pin and the conversation's file (its size
  // and time) are unchanged: a stat, not a read of the conversation and its earlier files, on each poll.
  let stamp = null;
  const chat = require('./chat');   // lazy, as in rowsAt
  try { const st = fs.statSync(chat.threadFile(chat.DIRECT, key)); stamp = st.size + ':' + st.mtimeMs; } catch { stamp = null; }
  const sig = [pin.at, pin.from, pin.setAt, stamp].join('|');
  const seen = GONE_SEEN.get(key);
  if (stamp !== null && seen && seen.sig === sig) return seen.gone;
  const got = rowsAt(key, pin.at, typeof pin.from === 'string' ? pin.from : null);
  if (got.status === 'unreadable') return false;
  const gone = got.status === 'no-thread' || got.hits.length === 0;
  if (stamp !== null) { if (GONE_SEEN.size > 500) GONE_SEEN.clear(); GONE_SEEN.set(key, { sig, gone }); }
  return gone;
}

/* The words a pin keeps of a row: its text, or the names of what it attached when it has no text. */
function rowWords(m) {
  const text = typeof m.text === 'string' ? m.text.replace(/\s+$/, '') : '';
  if (text) return text;
  const files = Array.isArray(m.attachments) ? m.attachments : (m.attachment ? [m.attachment] : []);
  const names = files.map((a) => (a && typeof a.name === 'string' ? a.name : '')).filter(Boolean);
  return names.length ? '[attached: ' + names.join('; ') + ']' : '';
}

/* Pin the row of the direct conversation with `agentKey` sent at `at` (and from `from`, see hitsIn), set by `by`.
   `mask` (optional) is applied to the row's words before they are kept (the setup guide's thread is masked as read).
   Returns { ok, pin, replaced } with replaced the pin it took the place of (or null), or { ok: false, status, because }
   with status 400 (a bad shape), 404 (no such message), 409 (two messages share that time) or 503 (the conversation or
   the pins could not be read; nothing changed). */
function setPin(agentKey, { at, from, by, mask, onlyIfNone = false, agentRow = false } = {}, now = Date.now()) {
  const key = typeof agentKey === 'string' ? agentKey : '';
  if (!key) return { ok: false, status: 400, because: 'we could not tell which conversation this is' };
  if (typeof at !== 'string' || !at.trim() || at.length > AT_MAX) return { ok: false, status: 400, because: 'say which message to pin (its time)' };
  if (from !== undefined && from !== null && typeof from !== 'string') return { ok: false, status: 400, because: 'that is not a sender we can read' };
  const when = at.trim();
  const found = rowsAt(key, when, from);
  if (found.status === 'no-thread') return { ok: false, status: 404, because: 'there is no conversation kept under that name' };
  if (found.status === 'unreadable') return { ok: false, status: 503, because: 'we cannot read this conversation right now, so nothing was pinned' };
  // agentRow: the page asking again by time for an agent's row kept under an earlier name; never the person's row.
  const hits = agentRow ? found.hits.filter((m) => typeof m.from === 'string' && m.from !== '') : found.hits;
  if (!hits.length) return { ok: false, status: 404, because: 'there is no message at that time in this conversation' };
  if (hits.length > 1) return { ok: false, status: 409, because: 'two messages in this conversation share that time, so we could not tell which one you meant' };
  const row = hits[0];
  let words = rowWords(row);
  if (typeof mask === 'function') { try { words = String(mask(words)); } catch { words = ''; } }
  const pin = {
    at: when,
    from: typeof row.from === 'string' ? row.from.slice(0, BY_MAX) : '',
    by: typeof by === 'string' ? by.slice(0, BY_MAX) : '',
    setAt: new Date(now).toISOString(),
    excerpt: excerptOf(words),
    cut: Array.from(String(words).toWellFormed()).length > EXCERPT_MAX,
  };
  // Read, change and write in one synchronous turn: only the board process writes this file.
  let all;
  try { all = readAll({ strict: true, now }); } catch { return { ok: false, status: 503, because: 'we could not read the pins just now, so nothing was pinned' }; }
  // A pin whose message is gone is hidden from every read (pinRowGone), so it is no pin here either: nothing is
  // "replaced" that the person never saw, and an Undo is not refused for it.
  const had = all[key] && !pinRowGone(key, all[key]) ? all[key] : null;
  // An Undo puts an unpinned decision back only while nothing has been pinned since (onlyIfNone).
  if (onlyIfNone && had) return { ok: false, status: 409, newer: true, because: 'a newer decision was pinned meanwhile, so the earlier one was not put back' };
  // Pinning the same message again replaces nothing (a retried request does this).
  const replaced = had && (had.at !== pin.at || had.from !== pin.from) ? { ...had } : null;
  all[key] = pin;
  try { writeAll(all); } catch { return { ok: false, status: 503, because: 'we could not write the pin down on this computer' }; }
  return { ok: true, pin: { ...pin }, replaced };
}

/** Take the conversation's pin off. Returns { ok, cleared } (cleared false when there was none). Throws when the file
 *  is there but cannot be read (the route answers 503, nothing changed). */
function clearPin(agentKey) {
  const all = readAll({ strict: true });
  const key = String(agentKey);
  const had = Object.prototype.hasOwnProperty.call(all, key);
  if (had) delete all[key];
  if (had || all[SET_ASIDE]) writeAll(all);
  return { ok: true, cleared: had };
}

/** Take the pin off only when it names the message at `at`, sent by `from` when that is given ('' the person; that message was deleted, so its words must not stay in
 *  the strip). Returns { ok, cleared }. Throws as clearPin does. */
function clearPinAt(agentKey, at, from) {
  const all = readAll({ strict: true });
  const key = String(agentKey);
  const had = Object.prototype.hasOwnProperty.call(all, key) && all[key].at === at
    && (typeof from !== 'string' || all[key].from === from);
  if (had) delete all[key];
  if (had || all[SET_ASIDE]) writeAll(all);
  return { ok: true, cleared: had };
}

/* The whole of the pinned message's words, for the strip opened on a decision longer than its excerpt (Splinter, 12-14:
   a message not loaded on the page must still open to all of it). { status: 'none' } with no pin, 'gone' when its row is
   no longer in the conversation, 'unreadable' when the conversation or the pins cannot be read, 'ambiguous' (with pin)
   when two rows now share its time, else
   { status: 'ok', pin, words }. Reads only. */
function pinWords(agentKey) {
  const key = String(agentKey);
  let pin;
  try { pin = pinOf(key); } catch { return { status: 'unreadable' }; }
  if (!pin) return { status: 'none' };
  const got = rowsAt(key, pin.at, typeof pin.from === 'string' ? pin.from : null);
  if (got.status === 'unreadable') return { status: 'unreadable' };
  if (got.status === 'no-thread' || !got.hits.length) return { status: 'gone' };
  // Two rows at the pin's time (and sender) since it was set: which one was pinned cannot be told, so no words are given
  // rather than another message's under the pin. Lasting, so it is not 'unreadable' (which a retry may cure).
  if (got.hits.length > 1) return { status: 'ambiguous', pin };
  return { status: 'ok', pin, words: rowWords(got.hits[0]) };
}

module.exports = { EXCERPT_MAX, fileFor, readAll, pinOf, pinRowGone, pinWords, setPin, clearPin, clearPinAt };
