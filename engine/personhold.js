'use strict';
/**
 * kosmos#10782: the person's own room posts that an agent could not be given because its screen had a question or a
 * permission prompt open. Nothing may be typed into an open question, and a colleague's post stopped there is kept
 * (engine/roomhold.js); the person's was refused and kept nowhere, so the agent was never told of it and the room said
 * nothing. Here it is kept, one small file per agent, and told once, in one line, when the agent can be typed into
 * again: at its next turn end, or at the board's next minute (a question can be closed with no turn after it).
 *
 * Its own file rather than another mark in roomhold's: a colleague's held post waits for turn ends, digests and quiet
 * rooms and is dropped when stale, and none of that is right for a request from the person, which is typed even mid-turn.
 *
 * An entry is { id, named, at, lost? }. `named`: the post @-named this agent (its line says so, as a live arrival's
 * does). An entry leaves when it was told, when the agent read the post in the room or answered it, when the person
 * deleted it, or when the agent left the project. One still here a day later is too old to act on (messages.staleHeld's
 * rule for an ask): it is not told, and `lost` keeps it here so the room can say the agent never got it.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const KEEP = 200;   // per project; only bounds the file
const SHOWN = 5;    // ids named in one line; the rest are counted
const MAX_AGE_MS = 24 * 60 * 60 * 1000;   // as messages.HELD_ASKED_MAX_MS

function fileFor(name) { return path.join(store.ROOT, 'roomhold', store.safeKey(String(name)) + '.person.json'); }

function readAll(name) {
  const out = Object.create(null);
  try {
    const got = JSON.parse(fs.readFileSync(fileFor(name), 'utf8'));
    if (got && typeof got === 'object' && !Array.isArray(got)) {
      for (const p of Object.keys(got)) {
        const list = (Array.isArray(got[p]) ? got[p] : []).filter((e) => e && typeof e.id === 'string' && /^m\d+$/.test(e.id));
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
function keep(name, projectId, id, named, at = Date.now()) {
  try {
    const all = readAll(name);
    const prior = (all[projectId] || []).filter((e) => e.id !== id);
    all[projectId] = prior.concat({ id, named: named === true, at }).slice(-KEEP);
    return writeAll(name, all);
  } catch { return false; }
}
function any(name) { try { return fs.existsSync(fileFor(name)) && Object.keys(readAll(name)).some((p) => waiting(name, p).length > 0); } catch { return false; } }
function waiting(name, projectId) { return (readAll(name)[projectId] || []).filter((e) => e.lost !== true); }
/* Every post of one project kept for this agent: id -> 'waiting' or 'lost'. */
function statesIn(name, projectId) {
  return new Map((readAll(name)[projectId] || []).map((e) => [e.id, e.lost === true ? 'lost' : 'waiting']));
}
/* 'waiting', 'lost', or null when this post is not (or no longer) kept for this agent. */
function stateOf(name, projectId, id) {
  return statesIn(name, projectId).get(id) || null;
}
/* Returns how many left; 0 when none or the file could not be written. */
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
   a colleague's note. Oldest first. It names the posts and how to read them; only the board's own ids are in it. */
function lineFor(projectId, shown, entries) {
  const name = String(shown == null ? '' : shown).trim();
  const project = name && /^[A-Za-z0-9._ -]+$/.test(name) ? name : projectId;
  const ids = entries.map((e) => e.id);
  const asked = entries.filter((e) => e.named).map((e) => e.id);
  const list = (x) => x.slice(0, SHOWN).join(', ') + (x.length > SHOWN ? ' and ' + (x.length - SHOWN) + ' more' : '');
  if (ids.length === 1) {
    return (asked.length ? '[message from your operator · ' + ids[0] + ' · project ' + project
      : '[from your operator in project ' + project + ' · ' + ids[0] + ' · for the whole room')
      + ' · sent while your screen was waiting for an answer · to read it, run: kosmos room ' + projectId + ' --post ' + ids[0]
      + ' · to answer, run: kosmos post --in-reply-to ' + ids[0] + ' ' + projectId + ']';
  }
  return (asked.length ? '[' + ids.length + ' messages from your operator · ' + list(ids) + ', oldest first · project ' + project
      + (asked.length < ids.length ? ' · addressed to you by name: ' + list(asked) : '')
    : '[' + ids.length + ' messages from your operator in project ' + project + ' · ' + list(ids) + ', oldest first · for the whole room')
    + ' · sent while your screen was waiting for an answer · to read them, run: kosmos room ' + projectId
    + ' · to answer one, run: kosmos post --in-reply-to <its id> ' + projectId + ']';
}

const telling = new Set();   // agents being told right now: a turn end and the minute's look can meet
/* Tell one agent what is kept for it, one line per project. `canTell(name)` answers whether it can be typed into now
   (no question open, running, not at a limit); `deliver` is the gated typing path, whose refusal leaves everything kept.
   An entry is cleared only after its line was typed, so a board that stops in between still has it. Never throws. */
async function tell(name, { deliver, roster, canTell, shownOf, stale, DELIVERY, now = Date.now() }) {
  const out = [];
  if (telling.has(name)) return out;
  telling.add(name);
  try {
    for (const projectId of Object.keys(readAll(name))) {
      let kept = waiting(name, projectId);
      if (!kept.length) continue;
      const shown = shownOf(projectId);
      if (!shown) { forgetProject(name, projectId); continue; }   // the project is gone
      let gone = null;
      try { gone = stale(projectId, kept.map((e) => e.id), name); } catch { gone = null; }
      const done = gone && gone.answered instanceof Set ? kept.filter((e) => gone.answered.has(e.id)) : [];
      if (done.length) { drop(name, projectId, done.map((e) => e.id)); kept = kept.filter((e) => !done.includes(e)); }
      const old = kept.filter((e) => Number.isFinite(e.at) && now - e.at > MAX_AGE_MS);
      if (old.length) {
        const all = readAll(name);
        for (const e of all[projectId] || []) if (old.some((o) => o.id === e.id)) e.lost = true;
        writeAll(name, all);
        kept = kept.filter((e) => !old.includes(e));
      }
      if (!kept.length || canTell(name) !== true) continue;
      const sent = await deliver(name, lineFor(projectId, shown, kept), roster);
      const state = sent && sent.state;
      if (state && state !== DELIVERY.COULD_NOT) {
        drop(name, projectId, kept.map((e) => e.id));
        out.push({ name, projectId, n: kept.length, state });
      }
    }
  } catch { /* they stay kept, and are tried again */ } finally { telling.delete(name); }
  return out;
}

module.exports = { keep, any, waiting, statesIn, stateOf, drop, forget, forgetProject, lineFor, tell, fileFor, MAX_AGE_MS };
