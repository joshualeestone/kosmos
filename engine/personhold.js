'use strict';
/**
 * kosmos#10782: the person's own room posts that an agent could not be given because its screen had a question or a
 * permission prompt open. Nothing may be typed into an open question, and a colleague's post stopped there is kept
 * (engine/roomhold.js); the person's was refused and kept nowhere, so the agent was never told of it and the room said
 * nothing. Here it is kept, one small file per agent, and told once, in one line, when the agent can be typed into
 * again: at its next turn end, or at the board's next minute (a question can be closed with no turn after it). Once, but
 * for a board that dies between typing the line and writing it down: then it is told again, never lost.
 *
 * Its own file rather than another mark in roomhold's: a colleague's held post waits for turn ends, digests and quiet
 * rooms and is dropped when stale, and none of that is right for a request from the person, which is typed even mid-turn.
 *
 * An entry is { id, named, at, note?, fed?, claim?, told? }. `named`: the post @-named this agent; `note`: what
 * the live line would have carried after the words (the attached files' paths); `fed`: the room is shared outside this
 * computer; `claim`: a whole-room ask that one of them should claim. Its line says each, as a live arrival's does.
 * `told` is when it was told, or when the agent read it in the room; such an entry stays a day, because an answer is
 * waited for from that moment and not from the post's own time. An entry goes when the person deletes the post, when the
 * agent answered it, or when it left the project. One still untold a day later is too old to act on (the rule
 * messages.staleHeld has for an ask): it is not told, and reads as 'lost', so the room can say the agent never got it; after two weeks it goes.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const KEEP = 200;   // per project; only bounds the file
const BATCH = 5;   // told in one line; the rest go in the next one, so no post is cleared without its id being said
const FORGET_MS = 14 * 24 * 60 * 60 * 1000;   // after this nobody is looking for the "did not reach" line
const RECORD_MS = 10 * 60 * 1000;   // a post is recorded once every member's delivery ended; past this it never was
const MAX_AGE_MS = 24 * 60 * 60 * 1000;   // as messages.HELD_ASKED_MAX_MS

function fileFor(name) { return path.join(store.ROOT, 'roomhold', store.safeKey(String(name)) + '.person.json'); }

function readAll(name, now = Date.now()) {
  const out = Object.create(null);
  try {
    const got = JSON.parse(fs.readFileSync(fileFor(name), 'utf8'));
    if (got && typeof got === 'object' && !Array.isArray(got)) {
      for (const p of Object.keys(got)) {
        /* Age is read here, not written by the telling, so it holds for an agent nothing looks at any more too. */
        const list = (Array.isArray(got[p]) ? got[p] : []).filter((e) => e && typeof e.id === 'string' && /^m\d+$/.test(e.id)
          && now - e.at <= FORGET_MS && !(e.told && now - e.told > MAX_AGE_MS));
        if (list.length) out[p] = list;
      }
    }
  } catch { /* nothing kept */ }
  return out;
}
function writeAll(name, all) {
  const file = fileFor(name);
  const kept = Object.create(null);
  for (const p of Object.keys(all)) if (all[p].length) kept[p] = all[p];
  if (!Object.keys(kept).length) { fs.rmSync(file, { force: true }); return true; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  require('./securewrite').writeSecret(file, JSON.stringify(kept), 0o600, { atomicOnly: true });
  return true;
}

/* Keep one post. False when it could not be written, so the caller says the agent was not reached, as before. */
function keep(name, projectId, id, more = {}, at = Date.now()) {
  try {
    toldHere.delete(keyOf(name, projectId, id));
    const all = readAll(name);
    const prior = (all[projectId] || []).filter((e) => e.id !== id);
    all[projectId] = prior.concat({ id, named: more.named === true, at,
      ...(typeof more.note === 'string' && more.note ? { note: more.note } : {}),
      ...(more.fed === true ? { fed: true } : {}), ...(more.claim === true ? { claim: true } : {}) }).slice(-KEEP);
    return writeAll(name, all);
  } catch { return false; }
}
/* Told, as this board knows it, for a post whose entry could not be updated (a full disk): without it the same line
   would be typed again every minute. */
const toldHere = new Map();   // name + project + id -> ms
const keyOf = (name, projectId, id) => JSON.stringify([String(name), projectId, id]);
const toldAtOf = (name, projectId, e) => (Number.isFinite(e.told) ? e.told : toldHere.get(keyOf(name, projectId, e.id)) || null);
function any(name) { try { return fs.existsSync(fileFor(name)) && Object.keys(readAll(name)).some((p) => waiting(name, p).length > 0); } catch { return false; } }
/* Whether anything is kept for anybody, from the folder's names alone: the minute's look reads no roster otherwise. */
function anyKept() { try { return fs.readdirSync(path.join(store.ROOT, 'roomhold')).some((f) => f.endsWith('.person.json')); } catch { return false; } }
const isLost = (e, now) => now - e.at > MAX_AGE_MS;
function waiting(name, projectId, now = Date.now()) { return (readAll(name, now)[projectId] || []).filter((e) => !isLost(e, now) && toldAtOf(name, projectId, e) === null); }
/* Every post of one project this agent has not been given: id -> 'waiting' or 'lost'. */
function statesIn(name, projectId) {
  return new Map((readAll(name)[projectId] || []).filter((e) => toldAtOf(name, projectId, e) === null).map((e) => [e.id, isLost(e, Date.now()) ? 'lost' : 'waiting']));
}
/* kosmos#10827: for the room's rows, every post still on record for this agent in one read: 'waiting', 'lost', or
   'given' once it was told. A post taken out altogether (drop, forgetProject, an unreadable file) is in none of them,
   so the page can tell "given" from "no longer on record" instead of reading both from absence. */
function roomStates(name, projectId) {
  const now = Date.now();
  return new Map((readAll(name, now)[projectId] || []).map((e) => [e.id,
    toldAtOf(name, projectId, e) !== null ? 'given' : isLost(e, now) ? 'lost' : 'waiting']));
}
/* For a caller with many posts, the file read once: by id, { toldAt } (ms, null while untold), or null when the post was
   never kept for it. */
function lookup(name, projectId) {
  const by = new Map((readAll(name)[projectId] || []).map((e) => [e.id, { toldAt: toldAtOf(name, projectId, e) }]));
  return (id) => by.get(id) || null;
}
/* 'waiting', 'lost', or null when this post is not (or no longer) kept back from this agent. */
function stateOf(name, projectId, id) { return statesIn(name, projectId).get(id) || null; }
/* The agent has these now: its line was typed, or it read them in the room. */
/* `read`: it read them in the room, whose text does not name a post's files, so one with files still has its line. */
function reached(name, projectId, ids, at = Date.now(), read = false) {
  const now = new Set(ids);
  try {
    const all = readAll(name);
    const mine = (all[projectId] || []).filter((e) => now.has(e.id) && !(read && e.note) && toldAtOf(name, projectId, e) === null);
    if (!mine.length) return;
    for (const e of mine) { e.told = at; delete e.note; toldHere.set(keyOf(name, projectId, e.id), at); }
    writeAll(name, all);
    for (const e of mine) toldHere.delete(keyOf(name, projectId, e.id));
  } catch { /* toldHere has it while this board runs */ }
}
/* Taken out altogether (the post was deleted or answered). Returns how many left. */
function drop(name, projectId, ids) {
  try {
    const gone = new Set(ids);
    const all = readAll(name);
    const prior = all[projectId] || [];
    const left = prior.filter((e) => !gone.has(e.id));
    if (left.length === prior.length) return 0;
    all[projectId] = left;
    return writeAll(name, all) ? prior.length - left.length : 0;
  } catch { return 0; }
}
function forgetProject(name, projectId) { return drop(name, projectId, (readAll(name)[projectId] || []).map((e) => e.id)); }
function forget(name) { try { fs.rmSync(fileFor(name), { force: true }); return true; } catch { return false; } }

/* The line, in the words the person's live arrival uses (messages.js `wrap`), so it is read as their request and not as
   a colleague's note. Oldest first. It names the posts and how to read each; only the board's own ids are in it. */
function lineFor(projectId, shown, entries) {
  const name = String(shown == null ? '' : shown).trim();
  const project = (name && /^[A-Za-z0-9._ -]+$/.test(name) ? name : projectId)
    + (entries.some((e) => e.fed === true) ? ' \u00b7 shared outside this computer, what you post here leaves it' : '');
  const ids = entries.map((e) => e.id);
  const asked = entries.filter((e) => e.named).map((e) => e.id);
  const one = ids.length === 1;
  const id = one ? ids[0] : '<its id>';
  const head = one
    ? (asked.length ? 'message from your operator \u00b7 ' + id + ' \u00b7 project ' + project
      : 'from your operator in project ' + project + ' \u00b7 ' + id + ' \u00b7 for the whole room')
    : ids.length + ' messages from your operator \u00b7 ' + ids.join(', ') + ', oldest first \u00b7 project ' + project
      + (asked.length === ids.length ? '' : asked.length ? ' \u00b7 addressed to you by name: ' + asked.join(', ') + '; the others are for the whole room' : ' \u00b7 for the whole room');
  return '[' + head + ' \u00b7 sent while nothing could be typed to you'
    + ' \u00b7 to read ' + (one ? 'it' : 'each') + ', run: kosmos room ' + projectId + ' --post ' + id
    + ' \u00b7 to answer' + (one ? '' : ' one') + ', run: kosmos post --in-reply-to ' + id + ' ' + projectId
    + (entries.some((e) => e.claim === true) ? ' \u00b7 if it asks for work one of you should do, claim it first: kosmos claim ' + projectId + ' ' + id : '')
    + ']';
}
/* The files of the posts told, as the live line carries them, each with its post when there are several. */
function notesOf(entries) {
  return entries.filter((e) => e.note).map((e) => (entries.length > 1 ? ' [with ' + e.id + ':]' : '') + e.note).join('') || undefined;
}

const beingTyped = new Set();   // posts whose line is on its way now: deleted at this moment, the agent must hear of it
function isBeingTyped(name, projectId, id) { return beingTyped.has(keyOf(name, projectId, id)); }
const telling = new Map();   // agents being told right now (a turn end and the minute's look can meet) -> that telling
/* Tell one agent what is kept for it. `canTell(name)` answers whether it can be typed into now (no question open,
   running, not at a limit); `deliver` is the gated typing path, whose refusal leaves everything kept; `inRoom(projectId)`
   reads the room once and answers per post id: true when agents can read it there, false when not, null when the room
   could not be read. At most one line per call: what was typed may have changed
   the screen this roster describes, so another project's, or the rest, waits for the next look. Never throws. */
function tell(name, deps) {
  if (telling.has(name)) return telling.get(name);
  const run = tellOnce(name, deps).catch(() => []).finally(() => telling.delete(name));
  telling.set(name, run);
  return run;
}
async function tellOnce(name, { deliver, roster, canTell, shownOf, stale, inRoom, DELIVERY, now = Date.now() }) {
  for (const projectId of Object.keys(readAll(name))) {
    let kept = waiting(name, projectId, now);
    if (!kept.length) continue;
    const shown = shownOf(projectId);
    /* Only one it answered by its id. staleHeld's wider `answered` also holds posts it is assumed to have read before
       answering a later one, and an assumption must not lose the person's request. */
    let cited = null;
    try { cited = stale(projectId, kept.map((e) => e.id), name).cited; } catch { cited = null; }
    const done = kept.filter((e) => cited instanceof Set && cited.has(e.id));
    const seen = shown ? inRoom(projectId) : () => true;   // the room read once for all of them
    const there = new Map(kept.map((e) => [e.id, seen(e.id)]));
    const unread = kept.filter((e) => !done.includes(e) && there.get(e.id) !== true);
    // Not in the room agents read: still being delivered to others (wait), or never recorded, or archived since.
    const gone = unread.filter((e) => there.get(e.id) === false && !(now - e.at <= RECORD_MS));
    if (done.length || gone.length) drop(name, projectId, done.concat(gone).map((e) => e.id));
    kept = kept.filter((e) => !done.includes(e) && !unread.includes(e));
    // No name: its project's record could not be read just now. Kept; age above and forgetProject end it.
    if (!shown || !kept.length || canTell(name) !== true) continue;
    const batch = kept.slice(0, BATCH);
    const keys = batch.map((e) => keyOf(name, projectId, e.id));
    for (const k of keys) beingTyped.add(k);
    let sent = null;
    try { sent = await deliver(name, lineFor(projectId, shown, batch), roster, undefined, notesOf(batch)); }
    finally { for (const k of keys) beingTyped.delete(k); }
    const state = sent && sent.state;
    if (!state || state === DELIVERY.COULD_NOT || sent.untold === true) return [];   // kosmos#10797: typed, but a question opened before its Enter
    reached(name, projectId, batch.map((e) => e.id), now);
    return [{ name, projectId, n: batch.length, state }];
  }
  return [];
}

module.exports = { keep, any, anyKept, waiting, statesIn, roomStates, stateOf, lookup, reached, drop, isBeingTyped, forget, forgetProject, lineFor, tell, fileFor, MAX_AGE_MS };
