'use strict';

/*
 * #4624 (#4580 item 9): a colleague's room post that does not name you is not typed into your
 * session while you are in the middle of a turn.
 *
 * What was there. engine/messages.js typed every room post into every member's pane. A post that
 * named nobody arrived as "[background from your colleague X ... not addressed to you]", which is
 * still a turn: in a five-member room one agent thinking out loud cost four turns that each ended in
 * "not addressed to me, nothing to do". And a post typed into a WORKING agent waits in its composer
 * and lands after the turn, by which time the room may already have answered it.
 *
 * What this does, and only this. An AGENT's post that does not @-name you, arriving while your own
 * latest report is a fresh `working` or an `idle` written by your turn-end hook (the #4624 follow-up, 0.7.15 diagnostic H7: idle members were still
 * woken by every colleague's post, a turn each that ended in "not addressed to me"), is HELD instead of typed: its id is kept in a small file of
 * yours. The post is still in the room and still lists you in `to` (you are told about it, below).
 * You hear about held posts in ONE line, at whichever comes first:
 *   - your next `idle` report (the turn ended): the board types the line then, one turn for all of
 *     them instead of one per post (flushOnIdle, run by /api/report);
 *   - the next room post in that project that IS typed to you (addressed, from the person, or
 *     background while you are idle): the line rides on that arrival (clauseFor + cleared by the
 *     caller once it was typed).
 * A held post is never typed later on its own, so a post the room already answered never re-wakes
 * you (the card's third point). #4926: a held post that asks nothing of you and has gone stale (older than
 * messages.HELD_TELL_MAX_MS, counted from a quota pause's end for a quota hold, or the room's loop guard stopped the
 * conversation after it) is dropped from that line instead (withoutStale): it is still in the room. #4926 R2: so is one
 * that asks something of you, once you have answered it, or a later post of another member's that it sat a few rows
 * before and that you answered (N7), or it is over a day old (messages.staleHeld).
 *
 * Left exactly as before: the person's posts (to the room or to you), any post that @-names you, and
 * every agent whose latest report is neither a fresh `working` nor `idle` (needs_you, blocked, stopped, never
 * reported, or a `working` older than the board's own decay window, status.REPORT_WORKING_DECAY_MS).
 * An idle member hears about held posts on its next typed arrival (named, the person, or a reply to its own post) or
 * at the end of its next turn: it is woken only when something is asked of it.
 * So a runner that does not report is never held, and a stale `working` report falls back to typing. A hook's `idle`
 * does not go stale (an idle member may wait for days), so one known residual: a member whose reporting breaks AFTER
 * its last idle (its hook turned off, a bridge losing its path) keeps holding un-addressed posts while it works. Nothing
 * is lost (the room keeps every post, and the next typed arrival carries the line); stated, not fixed (#4624 review 2).
 *
 * Brake: AGENT_WORKFORCE_ROOM_HOLD_OFF=1 types every post as before, including past the #4588 quota gate for room
 * posts (engine/messages.js typeInto). Posts held before the brake is turned on are told only by the next typed
 * arrival (the idle flush and flushReleased are off under it).
 *
 * Held only for a member the board can type into right now (chat.addressable), so a post to a dead or
 * missing pane is still refused as before rather than kept for someone who cannot hear it. Never held:
 * a reply to the member's own post (it is the answer they asked for, not background).
 *
 * Told once: whichever of the two paths above tells the member TAKES the ids first (take), and puts
 * them back only if its line could not be typed (restore), so an idle flush racing a typed arrival
 * cannot both carry the same line.
 *
 * Known limits: the held list is keyed like the self-report (store.safeKey of the board name), so two
 * names that key alike ("Pete" and "pete") share one list, as they share one report; an agent renamed
 * while it holds posts loses the line (the posts are still in the room). Removal forgets the list
 * (forget, called by engine/remove.js). Taking it off one project, or removing the project, drops that project's
 * list only (forgetProject, #5034, called through server.js clearLeftovers). A held post still counts toward the
 * room's arrival budget, which errs toward the valve closing sooner, never later.
 */

const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

/* The per-recipient outcome a held post records in the room log. The sender's aggregate treats it
   as placed (messages.js): the post is kept and the member will be told, so "do not re-post" holds (#4926: unless it
   asks nothing of the member and goes stale before it is told; the post itself is still in the room). */
const HELD = 'held';
/* kosmos#7246 slice 2: an agent's post that did not address this member (messages.addressedMembers): not typed, not
   held, in the room to read. Counts as placed for the sender: the post is where it was sent. */
const QUIET = 'quiet';
/* Ids kept per project per agent. The line names at most SHOWN of them and counts the rest; the cap
   only bounds the file if an agent never goes idle and is never typed to. */
const KEEP = 200;
const SHOWN = 5;

function dir() { return path.join(store.ROOT, 'roomhold'); }
function fileFor(name) { return path.join(dir(), store.safeKey(String(name)) + '.json'); }

/* #5805: the held posts a Claude usage limit kept from this member, with the limit's reset (ISO), per project:
   `<member>.limit` beside its held file. withoutStale keeps such a post that names the member until a day after the
   reset, so the day rule (#4926 R2, counted from the post) cannot drop an ask the member could not read before its
   reset. Recorded wherever a limit hold keeps ids: a post's arrival (messages.js) and an idle flush the limit held. */
const LIMIT_ASK_GRACE_MS = 24 * 60 * 60 * 1000;
function limitFileFor(name) { return path.join(dir(), store.safeKey(String(name)) + '.limit'); }
function readLimits(name) {
  try {
    const got = JSON.parse(fs.readFileSync(limitFileFor(name), 'utf8'));
    return got && typeof got === 'object' && !Array.isArray(got) ? got : {};
  } catch { return {}; }
}
function noteLimit(name, projectId, ids, untilIso, now = Date.now()) {
  const until = Date.parse(untilIso);
  if (!Number.isFinite(until) || !Array.isArray(ids)) return false;
  try {
    const out = Object.create(null);
    for (const [p, m] of Object.entries(readLimits(name))) {   // entries past their grace are not kept
      if (!m || typeof m !== 'object') continue;
      for (const [id, u] of Object.entries(m)) {
        const t = Date.parse(u);
        if (Number.isFinite(t) && now - t <= LIMIT_ASK_GRACE_MS) (out[p] = out[p] || Object.create(null))[id] = u;
      }
    }
    for (const id of ids) {
      const k = plainId(id);
      const prev = out[projectId] ? Date.parse(out[projectId][k]) : NaN;
      if (!Number.isFinite(prev) || prev < until) (out[projectId] = out[projectId] || Object.create(null))[k] = new Date(until).toISOString();
    }
    return writeLimits(name, out);
  } catch {
    // Without the record these asks are judged a day old from the post, not the reset, and may be dropped.
    try { process.stdout.write('room-hold: ' + (name || '?') + ' could not record the usage limit for ' + ids.length + ' held ask(s) in ' + projectId + '\n'); } catch { /* never breaks a send */ }
    return false;
  }
}
function writeLimits(name, all) {
  const kept = Object.create(null);
  for (const [p, m] of Object.entries(all)) if (m && typeof m === 'object' && Object.keys(m).length) kept[p] = m;
  if (!Object.keys(kept).length) { try { fs.rmSync(limitFileFor(name), { force: true }); } catch { /* nothing to remove */ } return true; }
  fs.mkdirSync(dir(), { recursive: true });
  require('./securewrite').writeSecret(limitFileFor(name), JSON.stringify(kept), 0o600, { atomicOnly: true });
  return true;
}
function limitKept(name, projectId, id, now = Date.now()) {
  const m = readLimits(name)[projectId];
  const t = m && typeof m === 'object' ? Date.parse(m[plainId(id)]) : NaN;
  return Number.isFinite(t) && now - t <= LIMIT_ASK_GRACE_MS;
}

function off(env) { return !!(env && env.AGENT_WORKFORCE_ROOM_HOLD_OFF === '1'); }

/* #6256 item 1: the posts held because text sat in a member's input box (#6249, heldBy 'input'), by member, project
   and id. No wake may come for those (a person can clear the box by hand with no turn), so flushReleased tells the
   projects still holding one once the box reads empty. Only those projects: a plain post the #4624 idle hold kept in
   another project still waits for the next wake. Kept in memory: after a restart they wait for the next wake. */
const inputHeld = new Map();   // name -> Map(projectId -> Set(plain id))
function noteInput(name, projectId, id) {
  if (!name || !projectId || !id) return;
  const byProject = inputHeld.get(String(name)) || new Map();
  const ids = byProject.get(String(projectId)) || new Set();
  ids.add(plainId(String(id)));
  byProject.set(String(projectId), ids);
  inputHeld.set(String(name), byProject);
}
/* The projects that still hold one of the member's input-held posts; notes for posts gone since are dropped. */
function inputProjects(name) {
  const byProject = inputHeld.get(String(name));
  if (!byProject) return [];
  const live = [];
  for (const [p, ids] of [...byProject]) {
    const still = new Set(heldIn(String(name), p).map(plainId).filter((x) => ids.has(x)));
    if (still.size) { byProject.set(p, still); live.push(p); } else byProject.delete(p);
  }
  if (!byProject.size) inputHeld.delete(String(name));
  return live;
}
function forgetInput(name) { inputHeld.delete(String(name)); }
/* kosmos#7406: the posts the per-account cap held for a member of any runner but Antigravity (whose capped posts carry
   their own mark and are retried with its quota, below). A capped post that ASKS the member is stored with the @ mark,
   which other holds use too, so the cap's own posts are noted here and flushReleased retries exactly those once the cap
   lets the member through. Kept beside the held file, as the usage-limit notes are (review 1): no wake comes for an
   idle member, so a note lost to a board restart would leave its ask unsaid. */
const CAP_RETRY_MS = 10 * 60 * 1000;
const capTried = new Map();   // name -> when a cap retry last reached nothing (in memory: a restart tries at once)
function capBackingOff(name, now) {
  const at = capTried.get(String(name));
  return at !== undefined && now - at >= 0 && now - at < CAP_RETRY_MS;
}
function capFileFor(name) { return path.join(dir(), store.safeKey(String(name)) + '.cap'); }
/* kosmos#9735: the same project -> ids note file serves the cap (.cap) and a swarm's token-limit pause (.paused). */
function readNotes(file) {
  try {
    const got = JSON.parse(fs.readFileSync(file, 'utf8'));
    return got && typeof got === 'object' && !Array.isArray(got) ? got : {};
  } catch { return {}; }
}
function writeNotes(file, all) {
  const kept = Object.create(null);
  for (const [p, ids] of Object.entries(all)) if (Array.isArray(ids) && ids.length) kept[p] = ids;
  if (!Object.keys(kept).length) { try { fs.rmSync(file, { force: true }); } catch { /* nothing to remove */ } return true; }
  fs.mkdirSync(dir(), { recursive: true });
  require('./securewrite').writeSecret(file, JSON.stringify(kept), 0o600, { atomicOnly: true });
  return true;
}
function readCaps(name) { return readNotes(capFileFor(name)); }
function writeCaps(name, all) { return writeNotes(capFileFor(name), all); }
function noteCap(name, projectId, id) {
  if (!name || !projectId || !id) return false;
  try {
    const all = readCaps(name);
    const ids = new Set(Array.isArray(all[projectId]) ? all[projectId] : []);
    ids.add(plainId(String(id)));
    all[projectId] = [...ids];
    return writeCaps(name, all);
  } catch {
    try { process.stdout.write('room-hold: ' + name + ' could not record a cap-held post in ' + projectId + '; it waits for the next wake\n'); } catch { /* never breaks a send */ }
    return false;
  }
}
/* The projects that still hold one of the member's cap-held posts; notes for posts gone since are dropped. */
function capProjects(name) {
  const all = readCaps(name);
  const projects = Object.keys(all);
  if (!projects.length) return [];
  const live = [];
  let changed = false;
  for (const p of projects) {
    const ids = new Set(Array.isArray(all[p]) ? all[p] : []);
    const still = heldIn(String(name), p).map(plainId).filter((x) => ids.has(x));
    if (still.length !== ids.size) changed = true;
    if (still.length) { all[p] = [...new Set(still)]; live.push(p); } else delete all[p];
  }
  if (changed) { try { writeCaps(name, all); } catch { /* re-checked next minute */ } }
  return live;
}
/* An Antigravity member's capped posts carry their own mark and are retried on its own path, so they are not noted. */
function agyCard(name, roster) {
  try { const c = require('./chat').resolveCard(roster, name); return Boolean(c && c.runner === 'antigravity'); } catch { return false; }
}
function forgetCap(name) { capTried.delete(String(name)); try { fs.rmSync(capFileFor(name), { force: true }); } catch { /* nothing to remove */ } }

/* kosmos#9735: a colleague's room post to a swarm that paused itself at its daily token limit (swarm.sweepOnce) was
   refused by the paused-swarm gate in chat's typingGate, and when that member was the only one it was to wake, the whole post was
   refused ("we could not get this post to anybody"). It is kept instead, noted here, and flushReleased tells it once the
   card no longer reads paused (the next day's sweep switches it back on, or the person sets it Active). No wake comes
   for an agent that is switched off, so without the note a kept post would wait for a turn that never starts. Kept
   beside the held file, as the cap notes are, so a board restart does not lose it. */
function pausedFileFor(name) { return path.join(dir(), store.safeKey(String(name)) + '.paused'); }
function pausedByLimit(card) {
  return Boolean(card && card.isNamedOurs === true && card.swarm && card.swarm.active === false && card.swarm.pausedBecause === 'limit');
}
/* kosmos#10790: the same note for a post held by a question on the screen of an agent that is not Claude. Claude's menus
   stand inside a turn, so a turn end follows the answer; Codex's hook question stands at startup, before any turn, and
   closing it wakes nobody. flushReleased's paused path then tells it once no menu is up. `sent`: the hold, or the floor's
   refusal there (a person's post), after which the older held posts are put back and noted again. */
function noWakeAfterMenu(sent, card) {
  return Boolean(sent && ((sent.held === true && sent.heldBy === 'menu') || sent.menuOpen === true || sent.scrolled === true || sent.untold === true) && card && String(card.runner || 'claude') !== 'claude');
}
function notePaused(name, projectId, id) {
  if (!name || !projectId || !id) return false;
  try {
    const all = readNotes(pausedFileFor(name));
    const ids = new Set(Array.isArray(all[projectId]) ? all[projectId] : []);
    ids.add(plainId(String(id)));
    all[projectId] = [...ids];
    return writeNotes(pausedFileFor(name), all);
  } catch {
    try { process.stdout.write('room-hold: ' + name + ' could not record a post held while it is paused in ' + projectId + '\n'); } catch { /* never breaks a send */ }
    return false;
  }
}
/* The projects that still hold one of the member's pause-held posts; notes for posts gone since are dropped. */
function pausedProjects(name) {
  const all = readNotes(pausedFileFor(name));
  const projects = Object.keys(all);
  if (!projects.length) return [];
  const live = [];
  let changed = false;
  for (const p of projects) {
    const ids = new Set(Array.isArray(all[p]) ? all[p] : []);
    const still = heldIn(String(name), p).map(plainId).filter((x) => ids.has(x));
    if (still.length !== ids.size) changed = true;
    if (still.length) { all[p] = [...new Set(still)]; live.push(p); } else delete all[p];
  }
  if (changed) { try { writeNotes(pausedFileFor(name), all); } catch { /* re-checked next minute */ } }
  return live;
}
const pausedTried = new Map();   // name -> when a paused retry last reached nothing (in memory: a restart tries at once)
function pausedBackingOff(name, now) {
  const at = pausedTried.get(String(name));
  return at !== undefined && now - at >= 0 && now - at < CAP_RETRY_MS;
}
/* The quota and the working-at-once cap, read as the cap path reads them; a read that fails holds nothing, as there. */
function pausedQuotaFree(name, roster, now, env) {
  const q = require('./agyquota');
  try { if (q.heldForQuota(name, roster, now, undefined, env || process.env) !== null) return false; } catch { /* holds nothing */ }
  try { if (q.heldForCap(name, roster, now, undefined, env || process.env, undefined, true) !== null) return false; } catch { /* holds nothing */ }
  return true;
}
function forgetPaused(name) { pausedTried.delete(String(name)); try { fs.rmSync(pausedFileFor(name), { force: true }); } catch { /* nothing to remove */ } }

/* #4588 PR B: a post held because the member is an Antigravity agent paused on the shared Google quota may @-name
   the member (an agent's post is an automatic sender there, addressed or not). Its id is kept with this mark, so the
   line that later tells the member says which of the held posts ask for an answer. Board ids never start with it. */
const ADDRESSED = '@';
function addressedId(id) { return ADDRESSED + String(id); }
/* #4588 ask 3 (review 13): a post the Gemini cap held (kosmos#7406: or the per-account cap), that asks nothing of the member, is kept with this mark instead.
   The cap holds it while the member is idle, when no wake is coming, so flushReleased retries it; a post the ordinary
   #4624 idle hold kept is unmarked and waits for the member's next wake, cap or no cap. Board ids never start with it. */
const CAPPED = '^';
function cappedId(id) { return CAPPED + String(id); }
function isAddressed(x) { return typeof x === 'string' && x.startsWith(ADDRESSED); }
function isCapped(x) { return typeof x === 'string' && x.startsWith(CAPPED); }
function plainId(x) { return isAddressed(x) ? x.slice(ADDRESSED.length) : isCapped(x) ? x.slice(CAPPED.length) : x; }

/* The member's latest report is a fresh `working` (not older than the board's decay window). */
function workingNow(readReport, name, now, decayMs) {
  let rep;
  try { rep = readReport(name); } catch { return false; }
  if (!rep || rep.found !== true || rep.state !== 'working') return false;
  const at = Date.parse(rep.at);
  if (!Number.isFinite(at) || !Number.isFinite(now) || !Number.isFinite(decayMs)) return false;
  const age = now - at;
  return age >= 0 && age <= decayMs;
}

/* #4624 follow-up (0.7.15 diagnostic, H7): the member's latest report is an `idle` written by its own turn-end hook,
   or by a person's press on its permission prompt (kosmos#8036; both by 'auto'), at any age: its last turn ended and it is waiting. Typing a colleague's un-addressed post there starts a
   turn that ends in "not addressed to me". Only a hook's idle (review 1): it shows this runner's hook reports a turn's
   end, so the idle flush normally tells the member when its next turn ends, whatever woke it (a turn that errors or
   is interrupted may end without one; the posts then wait for the next). An idle the agent wrote itself shows nothing
   of the kind, so its posts are typed as before. An agent can write `report idle --auto` itself; that only affects
   what it is told. */
function idleNow(readReport, name) {
  let rep;
  try { rep = readReport(name); } catch { return false; }
  return !!(rep && rep.found === true && rep.state === 'idle' && rep.by === 'auto');
}

/* Whether this post is held for this member instead of typed. Pure apart from the injected read. */
function shouldHold({ name, operator, mentioned, answersAuthor, reachable, readReport, now, decayMs, env }) {
  if (off(env)) return false;
  if (operator === true) return false;
  if (mentioned && typeof mentioned.has === 'function' && mentioned.has(name)) return false;
  if (answersAuthor === name) return false;
  if (reachable !== true) return false;
  return workingNow(readReport, name, now, decayMs) || idleNow(readReport, name);
}

/* Null-prototype, so a project id such as "__proto__" is an own key like any other. */
function readAll(name) {
  const out = Object.create(null);
  try {
    const got = JSON.parse(fs.readFileSync(fileFor(name), 'utf8'));
    if (got && typeof got === 'object' && !Array.isArray(got)) {
      for (const k of Object.keys(got)) if (Array.isArray(got[k])) out[k] = got[k];
    }
  } catch { /* nothing held */ }
  return out;
}

function writeAll(name, all) {
  const file = fileFor(name);
  const keys = Object.keys(all).filter((k) => Array.isArray(all[k]) && all[k].length);
  if (!keys.length) { try { fs.rmSync(file, { force: true }); } catch { /* nothing to remove */ } return true; }
  const kept = Object.create(null);
  for (const k of keys) kept[k] = all[k];
  fs.mkdirSync(dir(), { recursive: true });
  require('./securewrite').writeSecret(file, JSON.stringify(kept), 0o600, { atomicOnly: true });   // #5434 slice 20: flushed before the rename (a unique temp; the folder after on POSIX); exact 0600
  return true;
}

/* Keep one post id for this member. Returns false when it could not be kept, so the caller types
   the post as before rather than losing it. */
/* #7246 review 2: keep at most KEEP ids, oldest first, dropping the oldest that ask NOTHING before any @ post that asks
   for an answer. A digest room now holds up to an hour of posts, so a busy hour must not push out the one class that
   has to be told. */
function capKept(ids) {
  if (ids.length <= KEEP) return ids;
  let over = ids.length - KEEP;
  const out = [];
  for (const x of ids) {
    if (over > 0 && !isAddressed(x)) { over -= 1; continue; }
    out.push(x);
  }
  return out.slice(-KEEP);   // only when more than KEEP of them ask: the oldest asks go then
}

function hold(name, projectId, id) {
  try {
    const all = readAll(name);
    const prior = Array.isArray(all[projectId]) ? all[projectId] : [];
    const ids = prior.filter((x) => plainId(x) !== plainId(id));
    // Kept once; a post keeps its mark if it is held again unmarked, and the addressed mark outranks the cap's.
    const bare = plainId(id);
    ids.push(isAddressed(id) || prior.includes(addressedId(bare)) ? addressedId(bare)
      : isCapped(id) || prior.includes(cappedId(bare)) ? cappedId(bare) : bare);
    all[projectId] = capKept(ids);
    return writeAll(name, all);
  } catch { return false; }
}

/* The ids held for this member in one project (oldest first), without clearing them. */
function heldIn(name, projectId) {
  const ids = readAll(name)[projectId];
  return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [];
}

/* Every project this member has held posts in. */
function heldProjects(name) {
  const all = readAll(name);
  return Object.keys(all).filter((k) => Array.isArray(all[k]) && all[k].length);
}

/* Take the ids held for this member in one project, clearing them in the same synchronous step, so no
   other path can read them again. Returns [] when there are none or they could not be taken. */
function take(name, projectId) {
  try {
    const all = readAll(name);
    const ids = Array.isArray(all[projectId]) ? all[projectId].filter((x) => typeof x === 'string') : [];
    if (!ids.length) return [];
    delete all[projectId];
    return writeAll(name, all) ? ids : [];
  } catch { return []; }
}

/* Put back ids whose line could not be typed, ahead of any held since, so the next line names them. */
function restore(name, projectId, ids) {
  if (!Array.isArray(ids) || !ids.length) return true;
  try {
    const all = readAll(name);
    const back = new Set(ids.map(plainId));
    const since = Array.isArray(all[projectId]) ? all[projectId].filter((x) => !back.has(plainId(x))) : [];
    all[projectId] = capKept(ids.concat(since));
    return writeAll(name, all);
  } catch { return false; }
}

/* #5034: the member was taken off ONE project: its held posts there are dropped, so its next idle line does not
   tell it about a room it has left (the posts are still in the room). Its other projects' holds are kept. Returns
   how many were dropped, 0 when none or they could not be. */
function forgetProject(name, projectId) {
  require('./personhold').forgetProject(name, projectId);   // kosmos#10782
  try {   // #5805: a left room's asks are not kept back either
    const all = readLimits(name);
    if (all[projectId]) { delete all[projectId]; writeLimits(name, all); }
  } catch { /* pruned a day after its reset anyway */ }
  try {   // kosmos#4926: and nothing of a left room's tellings is kept either
    const told = readTold(name);
    if (told[projectId]) { delete told[projectId]; writeTold(name, told); }
  } catch { /* pruned after TOLD_KEEP_MS anyway */ }
  return take(name, projectId).length;
}

/* #4926: the member read the room (`kosmos room`) and was SHOWN these post ids, so they are no longer held for it: its
   next idle line must not tell it, again, about a thread it has read (and may have answered in plain words, which R2's
   replyTo rule cannot see). Ids it was not shown (held after the read, or older than the rows it asked for) stay held.
   Returns how many were dropped; 0 when none, or when the held file could not be read or written (they stay held).
   Review 2: the read and the write are one synchronous step, and every hold, take and restore runs in the board process
   (messages.js, server.js), so no hold can land between them and be overwritten. Review 4 corrected my first wording:
   remove.js can also run from a separate tool (tools/cleanup-fixture-tokens-5418.js), where `forget` deletes a removed
   agent's whole file; a drop that read just before that delete would write that agent's list back. Not traced further:
   it needs a room read by the agent being removed, in the same instant. */
function dropShown(name, projectId, shownIds) {
  try {
    const shown = new Set((Array.isArray(shownIds) ? shownIds : []).filter((x) => typeof x === 'string').map(plainId));
    if (!shown.size) return 0;
    const all = readAll(name);
    const prior = Array.isArray(all[projectId]) ? all[projectId] : [];
    const kept = prior.filter((x) => !shown.has(plainId(x)));
    if (kept.length === prior.length) return 0;
    all[projectId] = kept;
    return writeAll(name, all) ? prior.length - kept.length : 0;
  } catch { return 0; }
}

/* kosmos#4926 (the live check on 0.7.96, 11-07): a held post keeps the outcome `held` on its row after it is told, so
   messages.laterOwnPost never counted the reader's later post for it, and seven asks a seat had answered stayed on its
   --unanswered list for good. When the member's own `kosmos room` read shows it a held post, the moment is kept here,
   per member, project and post id. Only that read: the idle line and an arrival's line name a held post by id, never
   its words, so a member cannot have answered it before reading the room. The earliest read wins. Entries go after
   TOLD_KEEP_MS (longer than --unanswered's age rule; kosmos#8300 also reads this record, and a held ask whose record has
   gone returns to the list, the safe way; under --all an older ask can go back on the list), at most
   TOLD_MAX per project, the newest kept. A write that fails keeps nothing, and the post stays listed: the safe
   direction. */
const TOLD_KEEP_MS = 4 * 24 * 60 * 60 * 1000;
const TOLD_MAX = 500;
function toldFileFor(name) { return path.join(dir(), store.safeKey(String(name)) + '.told.json'); }
function readTold(name) {
  const out = Object.create(null);
  try {
    const got = JSON.parse(fs.readFileSync(toldFileFor(name), 'utf8'));
    if (got && typeof got === 'object' && !Array.isArray(got)) {
      for (const p of Object.keys(got)) {
        const v = got[p];
        if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
        const m = Object.create(null);
        for (const id of Object.keys(v)) if (/^m\d+$/.test(id) && Number.isFinite(v[id])) m[id] = v[id];
        out[p] = m;
      }
    }
  } catch { /* nothing told */ }
  return out;
}
function writeTold(name, all) {
  const file = toldFileFor(name);
  const keys = Object.keys(all).filter((p) => all[p] && Object.keys(all[p]).length);
  if (!keys.length) { try { fs.rmSync(file, { force: true }); } catch { /* nothing to remove */ } return true; }
  const kept = Object.create(null);
  for (const p of keys) kept[p] = all[p];
  fs.mkdirSync(dir(), { recursive: true });
  require('./securewrite').writeSecret(file, JSON.stringify(kept), 0o600, { atomicOnly: true });
  return true;
}
function noteTold(name, projectId, ids, at = Date.now()) {
  try {
    if (typeof projectId !== 'string' || !projectId || !Number.isFinite(at)) return false;
    const fresh = (Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string').map(plainId).filter((x) => /^m\d+$/.test(x));
    if (!fresh.length) return true;
    const all = readTold(name);
    const cut = at - TOLD_KEEP_MS;
    for (const p of Object.keys(all)) for (const id of Object.keys(all[p])) if (all[p][id] < cut) delete all[p][id];
    const mine = all[projectId] || Object.create(null);
    for (const id of fresh) if (!(id in mine) || mine[id] > at) mine[id] = at;
    const capped = Object.create(null);
    for (const id of Object.keys(mine).sort((a, b) => mine[a] - mine[b]).slice(-TOLD_MAX)) capped[id] = mine[id];
    all[projectId] = capped;
    return writeTold(name, all);
  } catch { return false; }
}
/* When each held post in this project reached this member, as id -> ms. Empty when none, or unreadable. */
function toldIn(name, projectId) {
  const m = readTold(name)[projectId];
  return new Map(m ? Object.keys(m).map((id) => [id, m[id]]) : []);
}

/* The member was removed: nothing held for it is told to anyone who later takes its name. */
function forget(name) {
  require('./personhold').forget(name);   // kosmos#10782
  forgetInput(name);   // #6256 item 1
  forgetCap(name);   // kosmos#7406
  forgetPaused(name);   // kosmos#9735
  try { fs.rmSync(toldFileFor(name), { force: true }); } catch { /* the held file is what matters */ }   // kosmos#4926
  try { fs.rmSync(limitFileFor(name), { force: true }); } catch { /* the held file is what matters */ }
  try { fs.rmSync(fileFor(name), { force: true }); return true; } catch { return false; }
}

/* The line, in the room's own bracket form. `shown` is the project as the member reads it (its name);
   the id is the one `kosmos room` takes. Ids are the board's own (m123), never member words. */
function clauseFor(projectId, shown, ids, { digest = false } = {}) {
  if (!ids.length) return '';
  /* The room's own rule for a name inside the bracket (messages.js shownProject): a person-written
     name that could close or bend the bracket is replaced by the id. */
  const name = String(shown == null ? '' : shown).trim();
  shown = name && /^[A-Za-z0-9._ -]+$/.test(name) ? name : projectId;
  const n = ids.length;
  const asked = ids.filter(isAddressed).map(plainId);
  const plain = ids.map(plainId);
  const named = plain.slice(-SHOWN).join(', ') + (n > SHOWN ? ' and ' + (n - SHOWN) + ' earlier' : '');
  if (asked.length) {
    /* #4588 PR B: some were held on the shared Google quota and name the member, so this line must not say nothing is
       asked. It names those posts and the answer command, like the room's own addressed arrival. */
    const k = asked.length;
    return '[While you were away, ' + n + ' room post' + (n === 1 ? '' : 's') + ' arrived in project ' + shown + ' (' + named + '). '
      + k + ' of them name' + (k === 1 ? 's' : '') + ' you and ask' + (k === 1 ? 's' : '') + ' for your answer ('
      + asked.slice(-SHOWN).join(', ') + (k > SHOWN ? ' and ' + (k - SHOWN) + ' earlier' : '') + '). Read them with: kosmos room '
      + projectId + ' and answer one with: kosmos post --in-reply-to <its id> ' + projectId
      /* kosmos#6593 item 3 (N7, Josh's five-model reports): long-lived sessions (Meta, Grok) answered posts again that
         they had already answered. Either the earlier answer cited nothing, so the board could not see it, or the model
         acted on the post again from its own history. Per post, never a blanket "you may stop": every id left
         here is one the board believes unanswered, and an agent that answered only some must still answer the rest. */
      + '. Any you already answered need nothing more.]';
  }
  // Neutral since the H7 follow-up: posts are held for a working member AND an idle one.
  /* #7246: a digest (a big room's hourly line) also says not to answer or log it, or each digest becomes a turn of
     posting and note-taking about posts that asked nothing. */
  if (digest) {
    return '[Hourly digest: ' + n + ' room post' + (n === 1 ? '' : 's') + ' not addressed to you arrived in project ' + shown + ' ('
      + named + '). Nothing is asked of you, so do not reply or write about them; read them with: kosmos room ' + projectId
      + ' only if they bear on your own work]';
  }
  return '[Since you last heard from this room, ' + n + ' room post' + (n === 1 ? '' : 's') + ' not addressed to you arrived in project '
    + shown + ' (' + named + '). Nothing is asked of you; read them with: kosmos room ' + projectId + ']';
}

/* #4926: telling a member about a held post is a WAKE (a typed line into an idle agent, which then answers it). A held
   post that asks nothing of the member and has gone stale (stale(projectId, plainIds, member) -> Set of stale plain ids,
   with an optional `evenIfAsked` Set of ids to drop even when addressed: the
   caller decides, messages.staleHeld says older than HELD_TELL_MAX_MS or the room's loop guard has stopped it since) is
   dropped rather than told: hours later, or after the room was stopped, it woke agents into one more short reply after
   the person had asked for quiet. A held post that names the member and asks for an answer is told unless the member
   has answered it, or a later post of another member's that it sat a few rows before (N7), or it is over a day old
   (#4926 R2, staleHeld's evenIfAsked). The post itself is in the room either way (kosmos room shows it). Without
   `stale`, nothing is dropped. */
function withoutStale(projectId, ids, stale, name) {
  if (!ids.length || typeof stale !== 'function') return ids;
  let gone;
  try { gone = stale(projectId, ids.map(plainId), name); } catch { return ids; }
  if (!(gone instanceof Set) || !gone.size) return ids;
  const asked = gone.evenIfAsked instanceof Set ? gone.evenIfAsked : new Set();   // #4926 R2: handled, or a day old
  /* #4926 R2 drops any id in `asked`; the staleness drop applies to every id that does not ask the member, which since
     #4588 ask 3 includes a cap-held one (^id) as well as a plain one: an @id is kept unless it is in `asked`. */
  /* #5805: an ask a usage limit kept from the member (noteLimit) is not dropped as a day old until a day after the
     limit's reset; one the member answered still is (`answered`, when staleHeld gives it; without it, nothing is
     kept back). */
  const answered = gone.answered instanceof Set ? gone.answered : asked;
  const now = Date.now();
  const kept = ids.filter((x) => {
    const p = plainId(x);
    if (asked.has(p)) return isAddressed(x) && !answered.has(p) && !!name && limitKept(name, projectId, p, now);
    return isAddressed(x) || !gone.has(p);
  });
  // Review 7 (Opus): a drop is said, so "why did my agent never hear about mN" has an answer in the board's log.
  if (kept.length < ids.length) {
    const why = (x) => (asked.has(plainId(x)) ? 'answered, shown before a post the member answered, or a day old' : 'stale');
    try { process.stdout.write('room-hold: ' + (name || '?') + ' dropped ' + (ids.length - kept.length) + ' held post(s) in ' + projectId + ' (' + ids.filter((x) => !kept.includes(x)).map((x) => x + ': ' + why(x)).join(', ') + ')\n'); } catch { /* never breaks a flush */ }
  }
  return kept;
}

/* #7246: how a project's members hear about room posts that do not name them. 'each' (the #4624 hold: one line at the
   member's next turn end), 'digest' (at most one line an hour per project; the turn end tells only a post that asks
   something of the member), or 'named' (never pushed; told only alongside the next post typed to the member). A
   project's own `roomNotices` wins; otherwise a project of more than BIG_ROOM members is 'digest'. Why: the turn-end
   line starts a turn, which ends in another idle report that flushes whatever arrived meanwhile, so in a busy big room
   an idle member never stopped (hundreds of turns a day, one agent over 1,000; #7246). The digest is an hour, not
   longer, because an unaddressed held post is dropped as stale after messages.HELD_TELL_MAX_MS (2 h, #4926): a longer
   digest would drop everything and say nothing. */
const NOTICE_MODES = ['each', 'digest', 'named'];
const BIG_ROOM = 8;
const DIGEST_MS = 60 * 60 * 1000;
function noticeMode(project) {
  if (!project || typeof project !== 'object') return 'each';
  if (NOTICE_MODES.includes(project.roomNotices)) return project.roomNotices;
  const members = Array.isArray(project.agents) ? project.agents.length : 0;
  return members > BIG_ROOM ? 'digest' : 'each';
}
/* When each member was last told a digest, per project: its own file beside the held list, so a digest is at most
   one an hour across board restarts. */
function digestFile(name) { return path.join(dir(), store.safeKey(String(name)) + '.digest.json'); }
/* Review 3: the same times in memory too, so a write that keeps failing (a full disk, a refused securewrite) cannot make
   every turn end a due digest, which is the very wake loop this card removes. The later of the two is used. */
const digestMem = new Map();
let digestWriteSaid = false;
function digestAt(name, projectId) {
  let at = null;
  try {
    const got = JSON.parse(fs.readFileSync(digestFile(name), 'utf8'));
    const v = got && typeof got === 'object' && !Array.isArray(got) ? got[projectId] : null;
    if (Number.isFinite(v)) at = v;
  } catch { /* none on disk */ }
  const mem = digestMem.get(String(name) + '\u0000' + projectId);
  if (Number.isFinite(mem) && (at === null || mem > at)) at = mem;
  return at;
}
function digestDue(name, projectId, now) {
  const at = digestAt(name, projectId);
  return at === null || !Number.isFinite(now) || now - at >= DIGEST_MS || now < at;
}
function noteDigest(name, projectId, now) {
  digestMem.set(String(name) + '\u0000' + projectId, now);
  try {
    let all = Object.create(null);
    try {
      const got = JSON.parse(fs.readFileSync(digestFile(name), 'utf8'));
      if (got && typeof got === 'object' && !Array.isArray(got)) for (const k of Object.keys(got)) if (Number.isFinite(got[k])) all[k] = got[k];
    } catch { /* none yet */ }
    all[projectId] = now;
    fs.mkdirSync(dir(), { recursive: true });
    require('./securewrite').writeSecret(digestFile(name), JSON.stringify(all), 0o600, { atomicOnly: true });
  } catch (err) {
    // Held in memory above, so the hour still holds while the board runs; said once, so a failing disk is visible.
    if (!digestWriteSaid) {
      digestWriteSaid = true;
      try { process.stdout.write('room-hold: could not record a digest time on disk (' + ((err && err.code) || 'error') + '); keeping it in memory until the board restarts\n'); } catch { /* never breaks a flush */ }
    }
  }
}
/* A held post that names the member and asks for its answer (the @ mark): told at once in any mode. A cap-marked post
   (^) asks nothing; it waits for the digest like any other (review 1: counting it made a Gemini member's every post in a
   digest room skip the digest). */
function urgent(x) { return isAddressed(x); }
/* A digest the gate held (a menu, a limit, the quota, the cap) is tried again this long after, not every minute
   (review 1: the #4797 shape, the held file taken and rewritten each minute while the hold lasted). */
const DIGEST_RETRY_MS = 10 * 60 * 1000;

/* The turn ended: tell the member, one line per project, about what was held. `deliver` is the board's
   typing path (chat.deliverAsync). An id is cleared only once its line was typed (anything but
   COULD_NOT), so a pane that could not take it keeps it for the next arrival; a stale one (#4926, withoutStale) is
   cleared without being told. Never throws. */
async function flushOnIdle(name, { deliver, roster, shownOf, DELIVERY, env, stale, askedOnly, afterOf, only, modeOf, now = Date.now() }) {
  const out = [];
  if (off(env)) return out;
  for (const projectId of heldProjects(name)) {
    if (Array.isArray(only) && !only.includes(projectId)) continue;   // #6256 item 1: the projects named, the rest untouched
    /* #7246: in a 'digest' or 'named' project, posts that ask nothing of the member are not told at a turn end (that is
       the wake that kept a busy room's idle members going); only a due digest tells them. A project holding nothing
       urgent and no due digest is left untouched, not taken and rewritten (#4797). */
    let mode = 'each';
    if (typeof modeOf === 'function') { try { mode = modeOf(projectId) || 'each'; } catch { mode = 'each'; } }
    const due = mode === 'digest' && digestDue(name, projectId, now);
    const quiet = mode !== 'each' && !due;
    if (quiet && askedOnly !== true && !heldIn(name, projectId).some(urgent)) continue;
    /* #5805: the Claude retry (flushReleased) tells only a project holding an ask a usage limit kept (limitKept), and
       only once it survives the staleness rule; any other project is left untouched (not taken and rewritten every
       minute, #4797) for the member's next wake. */
    const limitAsk = (x) => isAddressed(x) && limitKept(name, projectId, x);
    if (askedOnly === true && !heldIn(name, projectId).some(limitAsk)) continue;
    let ids = withoutStale(projectId, take(name, projectId), stale, name);
    if (!ids.length) continue;
    if (askedOnly === true && !ids.some(limitAsk)) { restore(name, projectId, ids); continue; }
    if (quiet) {
      // #7246: only what asks something is told now; the rest waits, still held, for the digest (or the next typed arrival).
      const wait = ids.filter((x) => !urgent(x));
      ids = ids.filter(urgent);
      if (wait.length) restore(name, projectId, wait);
      if (!ids.length) continue;
    }
    let shown = projectId;
    try { shown = shownOf(projectId) || projectId; } catch { /* the id reads fine */ }
    /* #4926 N7 diagnostic: the member's own posts since each post told, read BEFORE the line is typed (so a reply the
       member posts in that moment is not counted). Best effort: a failed read logs nothing extra. */
    let after = null;
    if (typeof afterOf === 'function') { try { after = afterOf(projectId, ids.map(plainId), name) || null; } catch { after = null; } }
    let state;
    let capped = false;
    let limitUntil = null;
    let refused = null;
    try {
      // kosmos#7406: telling a member the posts kept for it is a burst source (a turn end, a digest, the retry): it asks
      // for the per-account cap. These are other agents' posts; a person's post is never held, so never here.
      const sent = await deliver(name, clauseFor(projectId, shown, ids, { digest: due }), roster, undefined, undefined, { workCap: true });
      state = sent && (sent.untold === true ? DELIVERY.COULD_NOT : sent.state);   // kosmos#10797: typed, but a question opened before its Enter
      refused = sent;
      capped = !!(sent && sent.held === true && sent.heldBy === 'cap');
      if (sent && sent.held === true && sent.heldBy === 'limit') limitUntil = sent.limitReset;
    } catch { state = DELIVERY.COULD_NOT; }
    /* #4588 ask 3 (review 14): a working-at-once cap held this turn-end line, so the member is idle with no wake coming; its
       posts are put back with the cap's mark (an asked one keeps @), so flushReleased tells them once the cap frees. */
    // #5805: a usage limit held this flush: its ids keep their marks, and the reset is recorded for withoutStale.
    if (limitUntil) noteLimit(name, projectId, ids.filter(isAddressed), limitUntil);
    if (!state || state === DELIVERY.COULD_NOT) {
      restore(name, projectId, capped ? ids.map((x) => (isAddressed(x) ? x : cappedId(plainId(x)))) : ids);
      /* kosmos#9735: a flush (a turn end, a digest, another hold's retry) that took a limit-paused swarm's posts and
         was refused notes them again, since pausedProjects may have dropped their note while they were taken out. */
      let paused = false;
      try { const c = require('./chat').resolveCard(roster, name); paused = pausedByLimit(c) || noWakeAfterMenu(refused, c); } catch { paused = false; }   // kosmos#10790
      if (paused) for (const x of ids) notePaused(name, projectId, x);
    }
    else if (due) noteDigest(name, projectId, now);   // #7246: a digest was typed (or held for typing): the next waits an hour
    if (capped && !agyCard(name, roster)) for (const x of ids) noteCap(name, projectId, x);   // kosmos#7406: retried by flushReleased once the cap frees
    // A digest the gate refused is tried again in DIGEST_RETRY_MS, not at the next minute's sweep.
    if (due && (!state || state === DELIVERY.COULD_NOT)) noteDigest(name, projectId, now - DIGEST_MS + DIGEST_RETRY_MS);
    out.push({ projectId, n: ids.length, state, ...(due ? { digest: true } : {}), ...(after ? { after } : {}) });
  }
  return out;
}

/* #7246: the hourly digest. Once a minute, a member who is not in a fresh `working` turn (a working one is told at its
   turn end) and holds posts in a 'digest' project whose digest is due is told them, one line per such project, through
   flushOnIdle's own gated path. A member the board cannot type into is skipped, its posts waiting. Never throws. */
async function flushDigests(roster, { readReport, now, decayMs, deliver, shownOf, DELIVERY, env, stale, afterOf, modeOf, addressable }) {
  const out = [];
  if (off(env) || typeof modeOf !== 'function') return out;
  for (const card of Array.isArray(roster) ? roster : []) {
    try {
      if (!card || !card.sessionName) continue;
      const name = String(card.sessionName);
      const due = heldProjects(name).filter((p) => {
        let m = 'each';
        try { m = modeOf(p) || 'each'; } catch { m = 'each'; }
        return m === 'digest' && digestDue(name, p, now);
      });
      if (!due.length) continue;
      if (workingNow(readReport, name, now, decayMs)) continue;
      const canType = typeof addressable === 'function' ? addressable : require('./chat').addressable;   // a seam for the tests
      if (canType(name, roster).ok !== true) continue;
      for (const d of await flushOnIdle(name, { deliver, roster, shownOf, DELIVERY, env, stale, afterOf, only: due, modeOf, now })) out.push({ name, ...d });
    } catch { /* the posts stay held for the next minute */ }
  }
  return out;
}

/* #4588 PR B: the retry for posts held while an Antigravity agent was paused on the shared Google quota. Its idle
   report can come while its own timers are still held (the pool refills one agent at a time), and then the idle flush
   is held too and its ids are put back, with no further idle report until the agent's next turn. So once a minute,
   each of our antigravity agents that still holds posts and is not in a fresh `working` turn is flushed through the
   same gated path (a held verdict puts the ids back again). `isAgy` picks those cards; #5805 adds a Claude member
   holding an ask a usage limit kept (see the loop), and #6256 a project holding a post that text in a Claude member's
   input box held, once the box reads empty (see the loop). Every other #4624 hold is exactly as before. Never throws. */
async function flushReleased(roster, { isAgy, isLimitable, readReport, now, decayMs, deliver, shownOf, DELIVERY, env, stale, afterOf, boxEmpty, modeOf }) {
  const out = [];
  if (off(env)) return out;
  for (const card of Array.isArray(roster) ? roster : []) {
    try {
      if (!card || !card.sessionName) continue;
      /* #6256 item 1: the projects still holding a post that text in this member's input box held are told once the box
         reads empty, when the member is not in a fresh working turn, can be typed into, and no usage limit or sign-out
         holds it (accountHeldVerdict: a try then would only be refused and its ids put back, every minute, #4797). Until
         then, or when the box cannot be read, those posts wait as before. A minute that tells them skips the rest of this
         loop for the member (the agy and #5805 paths); anything they hold is looked at again a minute later. */
      const inName = String(card.sessionName);
      const inProjects = typeof boxEmpty === 'function' ? inputProjects(inName) : [];
      if (inProjects.length && !workingNow(readReport, inName, now, decayMs)) {
        const chatMod = require('./chat');
        if (chatMod.addressable(inName, roster).ok === true && !chatMod.accountHeldVerdict(inName, roster) && boxEmpty(card) === true) {
          const done = await flushOnIdle(inName, { deliver, roster, shownOf, DELIVERY, env, stale, afterOf, only: inProjects, modeOf, now });   // #7246: a digest room's unasked posts still wait
          inputProjects(inName);   // drop the notes for posts now told
          for (const d of done) out.push({ name: inName, why: 'input', ...d });
          continue;
        }
      }
      /* kosmos#7406: the per-account cap held these while the member was idle, so no wake is coming for them. Told once
         the member is not in a fresh working turn, can be typed into, no usage limit or sign-out holds it, and the cap
         lets it through; until then they wait, untouched. Antigravity members are left to their own path below. */
      const capIn = isAgy(card) ? [] : capProjects(inName);
      if (capIn.length && !workingNow(readReport, inName, now, decayMs) && !capBackingOff(inName, now)) {
        const chatMod = require('./chat');
        /* Review 1: a menu up or text in the box would hold the line again, and the take, put-back and log line would
           repeat every minute (#4797), so those wait too, as the input-box path above does. */
        if (chatMod.addressable(inName, roster).ok === true && !chatMod.accountHeldVerdict(inName, roster) && !chatMod.menuHeld(inName, roster)
          && (String(card.runner || 'claude') !== 'claude' || typeof boxEmpty !== 'function' || boxEmpty(card) === true)   // review 3: only a Claude box can be read; any other reads never-empty
          && require('./agyquota').heldForCap(inName, roster, now, undefined, env || process.env, undefined, true) === null) {
          const done = await flushOnIdle(inName, { deliver, roster, shownOf, DELIVERY, env, stale, afterOf, only: capIn, modeOf, now });
          capProjects(inName);   // drop the notes for posts now told
          for (const d of done) out.push({ name: inName, why: 'cap', ...d });
          // Review 5: a member that refused every line (a non-Claude pane on its own prompt reads none of the checks
          // above) is not tried again for CAP_RETRY_MS, rather than every minute (#4797).
          if (done.length && done.every((d) => !d.state || d.state === DELIVERY.COULD_NOT)) capTried.set(inName, now); else capTried.delete(inName);
          // Review 4: only a minute that told something skips the rest; a note left for a digest room's quiet post must
          // not keep this member from the usage-limit path below.
          if (done.length) continue;
        }
      }
      /* kosmos#9735 (and kosmos#10790: posts held by a question on a screen that no turn end follows): posts kept while
         this member's swarm was paused at its daily token limit are told once the card
         no longer reads switched off, the member is not in a fresh working turn, it can be typed into, no usage limit,
         sign-out, menu, shared Google quota or working-at-once cap holds it, and a Claude member's input box reads
         empty. A minute in which every line was refused is not tried again for CAP_RETRY_MS (#4797, as the cap path
         backs off). A minute that tells something skips the rest of this loop for the member, as the cap path does. */
      const pausedIn = pausedProjects(inName);
      if (pausedIn.length && !(card.swarm && card.swarm.active === false) && !workingNow(readReport, inName, now, decayMs) && !pausedBackingOff(inName, now)) {
        const chatMod = require('./chat');
        if (chatMod.addressable(inName, roster).ok === true && !chatMod.accountHeldVerdict(inName, roster) && !chatMod.menuHeld(inName, roster)
          && (String(card.runner || 'claude') !== 'claude' || typeof boxEmpty !== 'function' || boxEmpty(card) === true)   // as the cap path: only a Claude box can be read
          && pausedQuotaFree(inName, roster, now, env)) {
          const done = await flushOnIdle(inName, { deliver, roster, shownOf, DELIVERY, env, stale, afterOf, only: pausedIn, modeOf, now });
          for (const d of done) out.push({ name: inName, why: 'paused', ...d });
          if (done.length && done.every((d) => !d.state || d.state === DELIVERY.COULD_NOT)) pausedTried.set(inName, now); else pausedTried.delete(inName);
          if (done.length) continue;
        }
      }
      const agy = isAgy(card);
      // Read from the card before any file: only a capped or released Claude card has anything for #5805 below.
      // (chat and status are required here, not at the top: chat requires roomhold, so a top-level require would cycle.)
      const capped = card.state === require('./status').STATE.RATE_LIMITED && require('./chat').limitable(card);
      if (!agy && !capped && !(typeof isLimitable === 'function' && isLimitable(card))) continue;
      /* #5805: no idle report comes once a Claude usage limit resets, so a Claude member is retried here too, but only
         while `isLimitable` says its card reads idle off its screen (the server's predicate; never while it reads capped
         or busy) and only when it holds an ask a usage limit kept (limitKept). Every other hold on such a member waits
         for its next wake, as before. */
      const name = String(card.sessionName);
      if (!heldProjects(name).length) continue;
      /* #5805 review 7: a turn that fails on the limit ends with StopFailure, not Stop, so no idle flush runs for the
         asks held while it worked, and no arrival may come to record them. While the member is limit-held, record the
         limit for each held ask that has no record yet (once per ask: noteLimit is skipped for ids already kept). An ask
         `stale` already drops even when asked (answered, or a day old) is not recorded, so the day rule is not undone;
         it is only left alone here, not dropped, so nothing is logged for it. */
      // #5948: limitHeldVerdict, not accountHeldVerdict, on purpose: this block is about a turn that ended on the usage limit.
      if (!agy && typeof isLimitable === 'function') {
        const v = require('./chat').limitHeldVerdict(name, roster);
        if (v) {
          for (const p of heldProjects(name)) {
            let fresh = heldIn(name, p).filter((x) => isAddressed(x) && !limitKept(name, p, x));
            if (fresh.length && typeof stale === 'function') {
              let gone = null;
              try { gone = stale(p, fresh.map(plainId), name); } catch { gone = null; }
              const asked = gone && gone.evenIfAsked instanceof Set ? gone.evenIfAsked : new Set();
              fresh = fresh.filter((x) => !asked.has(plainId(x)));
            }
            if (fresh.length) noteLimit(name, p, fresh, v.limitReset);
          }
          continue;
        }
      }
      if (!agy && !(typeof isLimitable === 'function' && isLimitable(card))) continue;
      if (!agy && !heldProjects(name).some((p) => heldIn(name, p).some((x) => isAddressed(x) && limitKept(name, p, x)))) continue;
      if (workingNow(readReport, name, now, decayMs)) continue;
      /* #4624 follow-up (review 1/2): an idle member holding only posts that ask nothing of it waits for its next wake,
         as on every other runner; this minute retry is for posts the quota held that name it. That includes posts held
         while it worked whose turn-end line the quota refused: since the follow-up they wait for the next wake too. */
      /* #4588 ask 3 (review 13): the Gemini cap holds a post while its member is IDLE, so no wake will come for it; those
         posts carry the cap's mark and flush here once the cap lets the member through. Only those: a plain post the
         #4624 idle hold kept still waits for the next wake while a cap is set (review 1 retried every held post under a
         cap, which woke idle agents for posts that ask nothing of them). */
      if (idleNow(readReport, name) && !heldProjects(name).some((p) => heldIn(name, p).some((x) => isAddressed(x) || isCapped(x)))) continue;
      /* Review round 6: a member nothing can type into (stopped, no agent process, no target) is skipped, so its ids
         wait for the next typed arrival instead of a COULD_NOT, and a room-hold log line, every minute. */
      if (require('./chat').addressable(name, roster).ok !== true) continue;
      /* #4797: while the shared Google quota still holds this member, a try is refused and its ids put back: the held
         file rewritten twice and a COULD_NOT log line, every minute of the pause, with nothing told. Skip it until the
         hold lifts; its ids wait untouched. The same gate flushOnIdle's delivery applies (same function, card and memo;
         the same env in production, where the server passes process.env), so nothing reachable after the reset is
         skipped. */
      const agyquota = require('./agyquota');
      if (agyquota.heldForAgy(name, roster, now, agyquota.POOL_MEMO, env || process.env) != null) continue;   // #4588 ask 3: the cap too
      for (const d of await flushOnIdle(name, { deliver, roster, shownOf, DELIVERY, env, stale, askedOnly: !agy, afterOf, modeOf, now })) out.push({ name, ...d });   // #7246: and here
    } catch { /* the posts stay held for the next minute */ }
  }
  return out;
}

/* #4797: the server's log line for one flush result. "told of" only when something was: a refused try (COULD_NOT,
   nothing reached the pane) or a result with no state says it was not told, the same two cases flushOnIdle puts the
   ids back for. UNCONFIRMED is logged as told (flushOnIdle clears those ids; the line ends delivery=unconfirmed).
   `after` is appended to a told line (the quota retry says "after the quota hold"). */
function toldLine(name, d, after = '') {
  const DELIVERY = require('./chat').DELIVERY;
  return !d.state || d.state === DELIVERY.COULD_NOT
    ? `room-hold: ${name} could not yet be told of ${d.n} held post(s) in ${d.projectId} (delivery=${d.state || 'none'})\n`
    : `room-hold: ${name} told of ${d.n} held post(s) in ${d.projectId}${after ? ' ' + after : ''}, delivery=${d.state}${afterNote(d.after)}\n`;
}
/* #4926 N7 diagnostic: "; since each, the member's own posts here: m12: m13 (cites nothing), m15 (replies to m14);
   m16: none". Ids only, never text. `total` past the ones listed is said as "+N more". */
function afterNote(after) {
  if (!after || typeof after !== 'object') return '';
  const one = ([id, o]) => {
    if (!/^m\d+$/.test(id) || !o || !Array.isArray(o.after)) return null;
    if (!o.after.length) return id + ': none';
    const listed = o.after.filter((a) => a && /^m\d+$/.test(a.id))
      .map((a) => a.id + (a.cites && /^m\d+$/.test(a.cites)
        ? ' (replies to ' + a.cites + ((also) => (also.length ? ', also ' + also.join(', ') : ''))(Array.isArray(a.also) ? a.also.filter((x) => /^m\d+$/.test(x)) : []) + ')'   // kosmos#9422
        : ' (cites nothing)'));
    const more = Number.isInteger(o.total) && o.total > o.after.length ? ' +' + (o.total - o.after.length) + ' more' : '';
    return id + ': ' + listed.join(', ') + more;
  };
  const parts = Object.entries(after).map(one).filter(Boolean);
  return parts.length ? '; since each, the member\'s own posts here: ' + parts.join('; ') : '';
}
/* #4926 N7 (round 1): held posts that ride on a live arrival (messages.js) are told without a flush line; this says so
   in the flush's words, with the arrival's outcome (round 2): told only when typed, "could not yet be told" when held
   or refused (the ids were put back), so a telling is never counted that did not happen. */
function carriedLine(name, projectId, ids, after, state) {
  const DELIVERY = require('./chat').DELIVERY;
  // Round 3: typing started and threw, so they may have reached the member, and were put back to be told again.
  if (state === 'may-have') return `room-hold: ${name} may have been told of ${ids.length} held post(s) in ${projectId} on an arrival there (typing threw after it started), put back${afterNote(after)}\n`;
  const told = state && state !== 'held' && state !== DELIVERY.COULD_NOT;
  return told
    ? `room-hold: ${name} told of ${ids.length} held post(s) in ${projectId} on an arrival there, delivery=${state}${afterNote(after)}\n`
    : `room-hold: ${name} could not yet be told of ${ids.length} held post(s) in ${projectId} on an arrival there (delivery=${state || 'none'})\n`;
}

module.exports = { QUIET, noWakeAfterMenu, capKept, NOTICE_MODES, BIG_ROOM, DIGEST_MS, DIGEST_RETRY_MS, noticeMode, digestDue, noteDigest, flushDigests, withoutStale, HELD, KEEP, SHOWN, dir, fileFor, off, shouldHold, hold, heldIn, heldProjects, take, restore, forget, forgetProject, dropShown, noteTold, toldIn, TOLD_KEEP_MS, TOLD_MAX, clauseFor, flushOnIdle, addressedId, plainId, flushReleased, noteInput, noteCap, capProjects, forgetCap, agyCard, pausedByLimit, notePaused, pausedProjects, forgetPaused, pausedBackingOff, toldLine, cappedId, isAddressed, isCapped, noteLimit, limitKept, carriedLine };
