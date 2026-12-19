'use strict';

/**
 * #5805 slice 2a: `kosmos msg` messages kept for an agent that is out of usage, typed after the reset.
 *
 * messages.sendWithDelivery keeps a message here when chat.limitHeldVerdict holds its recipient; the board's minute
 * sweep (flush) types the kept messages in order once the recipient's card reads released, and drops one still kept
 * DROP_AFTER_MS past its reset (a `kosmos msg` held only by its recipient's input box: INPUT_DROP_AFTER_MS, kosmos#7936). One small file per agent under the store. Never throws.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const DROP_AFTER_MS = 24 * 60 * 60 * 1000;
/* kosmos#7936: a `kosmos msg` kept because the agent's input box held text not yet sent waits for a box, not a known
   reset, so a day was a day of silence for its sender after the round it belonged to had closed. It drops after
   INPUT_DROP_AFTER_MS (the 2 hours a held room post is told within, messages.HELD_TELL_MAX_MS), and its sender is told
   STILL_HELD_TELL_MS in that it is still held. A task line or a person's own message keeps the day and its own notices. */
const INPUT_DROP_AFTER_MS = 2 * 60 * 60 * 1000;
const STILL_HELD_TELL_MS = 10 * 60 * 1000;
function shortHold(e) { return !!e && e.input === true && !e.kind; }
/* Reviews 1-3: only while the box is the reason (`limited` false: the agent's queue is released on usage and sign-in,
   and its box reads text). Anything else, or a doubt, keeps the day, so a reset that comes later still types it. */
function dropAfter(e, limited) { return shortHold(e) && !limited ? INPUT_DROP_AFTER_MS : DROP_AFTER_MS; }
/* A notice that did not land is tried again no sooner than STILL_RETRY_MS. Reviews 7-9: and only while the sender's
   own delivery streak (deliverystreak.failCount, every failure kind, any recipient) plus its notices still in flight is
   at least two short of a stall alert's STALL_MIN_FAILS; any delivery that lands ends the streak. */
const STILL_RETRY_MS = 15 * 60 * 1000;
const stillTriedAt = new Map();   // id -> when a notice that did not land was tried
const stillInFlight = new Map();  // sender -> notices sent and not yet answered (review 9)
function forgetTold(id, at = Date.now()) { toldStill.delete(id); stillTriedAt.set(String(id), at); }
function inFlight(from, by) {
  const k = String(from), n = Math.max(0, (stillInFlight.get(k) || 0) + by);
  if (n) stillInFlight.set(k, n); else stillInFlight.delete(k);
}
function streakRoom(from) {
  try {
    const d = require('./deliverystreak');
    return d.failCount(String(from)) + (stillInFlight.get(String(from)) || 0) < d.STALL_MIN_FAILS - 1;
  } catch { return false; }
}
// Ids whose sender was told they are still held (in memory: a restart may tell a sender once more, the stated cost).
const toldStill = new Set();
// kosmos#7936: agent -> the last sweep at which its box was not the only reason (or the board's first sweep for it).
const limitedSeen = new Map();
const MAX_KEPT = 200;   // per agent, from all senders together
const MAX_PER_SENDER = 20;   // per agent per sender: one sender in a loop cannot crowd out the others
/* Typed per agent per minute: the roster is read once a minute, so an agent that hits its limit again mid-backlog is
   noticed within this many messages, not after the whole backlog. */
const PER_RUN = 5;
/* A task message's line kept for an agent out of usage (messages.keepTaskLine). A queue entry kind, never a row of
   the message log, so it is named here rather than in engine/messages.js, whose kinds are the log's. */
const TASK_KIND = 'task';

function dir() { return path.join(store.ROOT, 'limitqueue'); }
/* The store key alone can make two names one file (it lowercases and strips); a short hash of the exact name keeps
   every agent its own file, so no name has to be refused. */
function fileFor(name) {
  const n = String(name);
  return path.join(dir(), store.safeKey(n) + '-' + crypto.createHash('sha256').update(n).digest('hex').slice(0, 12) + '.json');
}

/* One agent's kept messages, read from its file: { ok, entries }. A missing file is ok and empty; a file that cannot be
   read or parsed (a rename in progress, too many open files) is NOT ok, so nothing built on it overwrites it. Only
   entries for this exact agent are returned. */
function readEntries(name) {
  let raw;
  try { raw = fs.readFileSync(fileFor(name), 'utf8'); }
  catch (err) { return { ok: !!err && err.code === 'ENOENT', entries: [] }; }
  let got;
  try { got = JSON.parse(raw); } catch { return { ok: false, entries: [] }; }
  if (!Array.isArray(got)) return { ok: false, entries: [] };
  return { ok: true, entries: got.filter((e) => e && typeof e.id === 'string' && typeof e.envelope === 'string' && e.to === String(name)) };
}
function list(name) { return readEntries(name).entries; }

function write(name, entries) {
  // force: a file already gone is no error, so any error here is a removal that failed.
  if (!entries.length) { try { fs.rmSync(fileFor(name), { force: true }); } catch { return false; } return true; }
  fs.mkdirSync(dir(), { recursive: true, mode: 0o700 });   // the file names say which agents have kept messages
  require('./securewrite').writeSecret(fileFor(name), JSON.stringify(entries), 0o600, { atomicOnly: true });
  return true;
}

/* Keep one message for `name`. Returns true when kept. */
function add(name, entry) { return addOrWhy(name, entry) === ''; }
/* As add, answering why a message was not kept ('' when it was): 'sender-cap', 'agent-cap', or 'store' (the file could
   not be read or written), so the sender is told the true reason. */
function addOrWhy(name, entry) {
  try {
    if (!entry || typeof entry.id !== 'string' || typeof entry.envelope !== 'string') return 'store';
    const read = readEntries(name);
    if (!read.ok) return 'store';   // an unreadable file is never overwritten: the sender is told it could not be kept
    const now = read.entries.filter((e) => e.id !== entry.id);
    if (now.length >= MAX_KEPT) return 'agent-cap';
    if (now.filter((e) => e.from === String(entry.from || '')).length >= MAX_PER_SENDER) return 'sender-cap';
    now.push({ id: entry.id, from: String(entry.from || ''), to: String(name), envelope: entry.envelope, at: entry.at, reset: entry.reset,
      key: typeof entry.key === 'string' ? entry.key : '', spill: typeof entry.spill === 'string' ? entry.spill : null,
      ...(entry.behind === true ? { behind: true } : {}),
      ...(entry.signin === true ? { signin: true } : {}),   // #5948: kept while its sign-in had stopped working
      ...(entry.input === true ? { input: true } : {}),   // #6774: kept while its input box held text not yet sent
      ...(entry.plain === true ? { plain: true } : {}),   // #6774: a person's message with no attachment, not a reply
      // #5805 slice 2b: a person's own message: its text and trailer are typed with the envelope, as the route types them.
      ...(entry.kind === 'dm' ? { kind: 'dm', text: String(entry.text || ''), trailer: String(entry.trailer || '') } : {}),
      // A task message's line: typed as it is, and on a drop its sender is told which task it was in. #5842: the task
      // itself (project id and number), so its conversation records the line sent or dropped; absent on older entries.
      ...(entry.kind === TASK_KIND ? { kind: TASK_KIND, about: String(entry.about || ''),
        // Whether the person sent it from the screen: an empty `from` alone is not that (an unnamed agent has none too).
        ...(entry.person === true ? { person: true } : {}),
        // #6359: a built notice (`kosmos task built`) rather than a task message, so its later notices say so.
        ...(entry.built === true ? { built: true } : {}),
        ...(typeof entry.projectId === 'string' && entry.projectId && Number.isSafeInteger(entry.task) && entry.task > 0
          ? { projectId: entry.projectId, task: entry.task } : {}) } : {}) });
    return write(name, now) ? '' : 'store';
  } catch { return 'store'; }
}

/* #8021: is anything kept for this agent? Asked of an idle agent whose box has stayed full: whatever it was first kept
   for (a limit that has since ended included), that box now stops it. A file that cannot be read this minute ends
   nothing (as heldInputToSay), so it answers yes. */
function heldForAgent(name) {
  const r = readEntries(name);
  return !r.ok || r.entries.length > 0;
}
function has(name, id) { return list(name).some((e) => e.id === id); }
/* The kept message with this send key (sender, text and the message it answers), at any age, or null. */
function keptByKey(name, key) { return (key && list(name).find((e) => e.key === key)) || null; }

function remove(name, id) {
  try {
    const read = readEntries(name);
    if (!read.ok) return false;   // unreadable: not rewritten (the caller remembers the id instead)
    return write(name, read.entries.filter((e) => e.id !== id));
  } catch { return false; }
}

/* The agents that have kept messages. */
function names() {
  try {
    return fs.readdirSync(dir()).filter((f) => f.endsWith('.json')).map((f) => {
      let got;
      try { got = JSON.parse(fs.readFileSync(path.join(dir(), f), 'utf8')); } catch { return null; }   // unreadable now: left alone, next minute
      const first = Array.isArray(got) ? got.find((e) => e && typeof e.to === 'string' && fileFor(e.to) === path.join(dir(), f)) || null : null;
      // Read, and nothing in it belongs here: removed, so it is not looked at every minute for ever.
      if (!first) { try { fs.rmSync(path.join(dir(), f), { force: true }); } catch { /* next minute */ } }
      return first ? first.to : null;
    }).filter(Boolean);
  } catch { return []; }
}

/* Ids this board already typed or dropped whose removal from the file failed: skipped (and their removal tried again)
   so a failed write never types a message twice or tells its sender twice. */
const done = new Set();
/* Ids being typed this moment: claimed before the await, so no other flush run (one that outlived the guard below)
   types the same message alongside it, or ahead of it. */
const typing = new Map();   // id -> when it was claimed
/* A claim older than CLAIM_STALE_MS is a paste that never settled: dropped, so one hung message does not hold its
   agent's queue until a restart (it is then tried again, the stated cost). Longer than FLUSH_STUCK_MS on purpose: a
   newer run that starts after the one-run guard frees waits behind a paste that is merely slow. */
const CLAIM_STALE_MS = 60 * 60 * 1000;
function claimedNow(id) {
  const since = typing.get(id);
  if (since === undefined) return false;
  if (Date.now() - since > CLAIM_STALE_MS) { typing.delete(id); return false; }
  return true;
}
function isTyping(id) { return claimedNow(id); }   // read by the tests
/* Typed (or dropped) already, its removal from the file having failed: still in the file, but not kept. */
function isDone(id) { return done.has(id); }   // read by the tests; the sweep reads `typing` itself
/* What the recipient is told about a kept message as it is typed: kept, and when it was sent, so a day-old go-ahead
   does not read as new. kosmos#8016: and, when the board knows the recipient has written to that sender since it was
   sent (`wroteBack`, set by the sweep from wroteBackSince), it says so, so a copy of work already answered reads as such
   rather than as a fresh ask. */
function keptNote(e) {
  const back = e && e.wroteBack === true && e.from ? '; you have written to ' + e.from + ' since' : '';
  const why = e && e.behind ? 'kept behind earlier messages'
    : e && e.signin ? 'kept for you while you were signed out'   // #5948
    : e && e.input ? 'kept for you while your input box held text not yet sent'   // #6774
    : 'kept for you while you were out of usage';
  // kosmos#11563: a task line with newer kept lines on the same task behind it says how many, so it is not acted on alone.
  // "Kept behind it" is what is true when it is typed; when (or whether) those are typed is not promised.
  const n = e && Number.isSafeInteger(e.newer) && e.newer > 0 ? e.newer : 0;
  const newer = n ? '; ' + n + (n === 1 ? ' newer line on this task is kept behind it' : ' newer lines on this task are kept behind it') : '';
  return ' [' + why + '; sent ' + (e && e.at) + newer + back + ']';
}
/* kosmos#8016: whether `e`'s recipient has sent its sender a `kosmos msg` since `e` was sent, from the message log's rows.
   Only an agent's kept message (no kind) with a named sender. A row counts when it answers this message by id
   (in_reply_to), or goes from the recipient to the sender later than `e.at`. Names are compared without case (review 1:
   a row's `to` is the name as typed, `kosmos msg Leo`, and the board resolves names without case, chat.resolveCard). A
   row whose send was refused (state could_not) reached nobody and is not counted; nor is one with no readable time.
   Never throws. */
const REFUSED_STATES = new Set(['could_not']);
function wroteBackSince(rows, e) {
  try {
    if (!e || e.kind || !e.from || !e.to || !Array.isArray(rows)) return false;
    const after = Date.parse(e.at);
    if (!Number.isFinite(after)) return false;
    const low = (v) => String(v == null ? '' : v).toLowerCase();
    const me = low(e.to), them = low(e.from);
    return rows.some((r) => r && r.kind === 'message' && !REFUSED_STATES.has(r.state) && low(r.from) === me
      && ((typeof r.in_reply_to === 'string' && r.in_reply_to === e.id) || (low(r.to) === them && Date.parse(r.at) > after)));
  } catch { return false; }
}
/* kosmos#8016 review 1: the entry as it is typed: with `wroteBack` only when the recipient wrote back AND the line still
   fits `maxText` with the longer note (a sender name longer than the budget's 32 characters, or an entry kept under an
   older, smaller budget, would otherwise be refused on every sweep and hold the agent's whole queue behind it). No
   limit given, or a doubt: the entry as it was, so the clause only ever adds words to a line that is typed anyway. */
function asTyped(e, wroteSince, maxText) {
  try {
    if (!e || e.kind || !e.from || typeof wroteSince !== 'function' || !Number.isFinite(maxText)) return e;
    if (wroteSince(e) !== true) return e;
    const te = { ...e, wroteBack: true };
    return String(te.envelope).length + keptNote(te).length <= maxText ? te : e;
  } catch { return e; }
}
/* kosmos#11563: the task line as it is typed, with `newer` set to how many kept task lines for the same task (any
   sender, a built notice included: it is news about the task too) come after it in the agent's file. Only when there
   are some, and only when the line still fits `maxText` with the longer note (as asTyped: a line too long to type would
   hold the agent's whole queue behind it). Otherwise, or on any doubt, the entry as it was. */
function withNewer(e, entries, maxText, gone = done) {
  try {
    if (!e || e.kind !== TASK_KIND || !e.projectId || !Number.isSafeInteger(e.task) || !Array.isArray(entries) || !Number.isFinite(maxText)) return e;
    const at = entries.findIndex((x) => x && x.id === e.id);
    if (at < 0) return e;
    // Still coming: every later entry in the file (one claimed by another path too), except one already typed or
    // dropped this run (`done`) whose removal from the file failed.
    const n = entries.slice(at + 1).filter((x) => x && x.kind === TASK_KIND && x.projectId === e.projectId && x.task === e.task && !gone.has(x.id)).length;
    if (!n) return e;
    const te = { ...e, newer: n };
    return String(te.envelope).length + keptNote(te).length <= maxText ? te : e;
  } catch { return e; }
}
/* Send now anyway (slice 2b) takes the same claim while it types a kept message, so the sweep skips it and a crash
   mid-typing leaves it kept (typed again, at worst) rather than lost. False when it is already claimed, or already
   typed (its removal from the file having failed), so Send now anyway answers 409 rather than type it twice. */
function claim(id) { if (claimedNow(id) || done.has(id)) return false; typing.set(id, Date.now()); return true; }
function release(id) { typing.delete(id); }
/* A kept message typed by another path (Send now anyway): removed, or, when the removal fails, remembered as done so
   the sweep never types it again. */
function settle(name, id) { if (!remove(name, id)) done.add(id); }
let flushingSince = 0;
let runToken = 0;
const FLUSH_STUCK_MS = 15 * 60 * 1000;
/* #7212: what a kept message was held for: 'input' (text sat unsent in the agent's input box, or the box could not be
   read), 'signin' (its account was signed out), 'behind' (kept behind earlier messages that were held), else 'limit'
   (its usage limit). */
function heldWhy(e) {
  if (e && e.input === true) return 'input';
  if (e && e.signin === true) return 'signin';
  if (e && e.behind === true) return 'behind';
  return 'limit';
}
/* #7212: agents with messages held behind their input box for at least `afterMs`, as [{ name, since, count }] (since:
   the oldest such message's arrival, ISO). The board says so once per held stretch rather than leaving it silent. */
function heldBehindInput(now, afterMs) {
  const out = [];
  for (const name of names()) {
    const held = list(name).filter((e) => e && e.input === true && Number.isFinite(Date.parse(e.at)));
    if (!held.length) continue;
    const oldest = held.reduce((a, e) => (Date.parse(e.at) < Date.parse(a.at) ? e : a));
    if (now - Date.parse(oldest.at) >= afterMs) out.push({ name, since: oldest.at, count: held.length });
  }
  return out;
}
/* #7212: which of `heldBehindInput`'s agents to say now: once per held stretch, and again each HELD_INPUT_RESAY_MS it
   lasts, so a hold of a week is a line a day rather than one line on its first half hour (review 3). `said` (a Map the
   caller keeps: name -> when it was last said) ends a stretch only when the agent has no input-held message at all,
   so delivering or dropping the oldest message of a stretch (a backlog drains five a minute; a week-long hold drops
   one a day) never says it early. Keyed on the stretch, not on its oldest message, for that reason (review 1). A
   file that cannot be read this minute (a write in progress) ends nothing: only a read that worked and found no
   input-held message, or no file at all, ends a stretch (review 2). */
function heldInputToSay(now, afterMs, said) {
  for (const n of [...said.keys()]) {
    const read = readEntries(n);
    if (read.ok && !read.entries.some((e) => e && e.input === true)) said.delete(n);
  }
  const out = heldBehindInput(now, afterMs).filter((h) => !said.has(h.name) || now - said.get(h.name) >= HELD_INPUT_RESAY_MS);
  for (const h of out) said.set(h.name, now);
  return out;
}
const HELD_INPUT_RESAY_MS = 24 * 60 * 60 * 1000;
/* #7212: after this long, messages held behind an input box are said in the board log (a usage limit is reported at
   the same half hour). */
const HELD_INPUT_SAY_MS = 30 * 60 * 1000;
const HELD_FOR = { input: 'once its input box was empty', signin: 'once it was signed in again', behind: 'once the messages kept ahead of it were given', limit: 'after its usage reset' };
/* #7212: the board log's line for a held message the sweep typed, with the reason it was held. */
function deliveredLine(d) {
  return 'limit-queue: ' + d.name + ' was given held message ' + d.id + ' ' + (HELD_FOR[d.why] || HELD_FOR.limit) + ', delivery=' + d.state + '\n';
}
/* The minute sweep. For each agent with kept messages: drop those past their reset by dropAfter (onDropped); then,
   when `isReleased(card, roster, live)` (the card for the agent in `roster`, and the messages still kept), type the
   rest in order with `deliver`. A message typed (placed or unconfirmed) is removed and reported (onDelivered); the
   first that is not stops that agent's run and stays. Returns [{ name, id, state, why }] for what was typed. */
/* #7212: true while a flush run is typing (one younger than FLUSH_STUCK_MS), so a reader of the input box can wait. */
function isFlushing() { return !!flushingSince && Date.now() - flushingSince < FLUSH_STUCK_MS; }
async function flush(roster, opts) {
  // One run at a time: a run still typing a backlog when the next minute starts would type each message twice. A run
  // that has not finished in FLUSH_STUCK_MS (a delivery that never settled) no longer blocks the next one.
  if (flushingSince && Date.now() - flushingSince < FLUSH_STUCK_MS) return [];
  const mine = ++runToken;
  flushingSince = Date.now();
  // Only this run frees the guard: a stuck run that finishes late must not clear a newer run's.
  try { return await flushOnce(roster, opts); } finally { if (runToken === mine) flushingSince = 0; }
}
async function flushOnce(roster, { deliver, isReleased, resolveCard, DELIVERY, onDelivered, onDropped, onStuck, onStillHeld, boxIsReason, wroteSince, maxText, now = Date.now() }) {
  const out = [];
  const saidTo = new Set();   // review 7-8: one notice per sender per sweep (any recipient), each failure counted before the next
  for (const name of names()) {
    const due = [];   // kosmos#7936: still-held notices, said once this agent's typing is over
    let released = false;
    try {
      const kept = [];
      for (const e of list(name)) {
        if (done.has(e.id)) { if (remove(name, e.id)) done.delete(e.id); toldStill.delete(e.id); stillTriedAt.delete(String(e.id)); continue; }   // typed or dropped already
        kept.push(e);
      }
      const live = [];
      /* kosmos#7936: the 2-hour rule applies only while the box is the reason (boxIsReason). Review 1: an agent held on its
         usage or sign-in as well keeps the day; review 2: so does a card that cannot be read or judged; review 3: so does
         a box that reads empty or unread (a backlog draining, a menu up) and a caller that passes no boxIsReason. */
      let limited = true;
      if (kept.some(shortHold)) {
        try { const c = boxIsReason ? resolveCard(roster, name) : null; limited = !(c && boxIsReason(c, roster)); } catch { limited = true; }
        // Review 4: and the first sweep since the board started counts as such a moment, so a restart never drops
        // a message the moment it sees the box (its 2 hours and its notice start then).
        if (limited || !limitedSeen.has(name)) limitedSeen.set(name, now);
      }
      // Review 2: the 2 hours count from when the box became the only reason (the last sweep that saw the agent limited).
      const seen = limitedSeen.get(name) || 0;
      for (const e of kept) {
        // Its reset, or when it arrived if the reset cannot be read: nothing is kept for ever.
        const reset = Number.isFinite(Date.parse(e.reset)) ? Date.parse(e.reset) : Date.parse(e.at);
        // Being typed this moment (a run that outlived the guard): not dropped under it.
        if (claimedNow(e.id)) { live.push(e); continue; }
        const short = shortHold(e) && !limited && Number.isFinite(reset);   // review 3: never "two hours" for a bad reset
        const from = short ? Math.max(reset, seen) : reset;
        if (!Number.isFinite(reset) || now - from > dropAfter(e, limited)) {
          if (!remove(name, e.id)) done.add(e.id);
          toldStill.delete(e.id); stillTriedAt.delete(String(e.id));
          try { if (onDropped) onDropped(e, roster, short); } catch { /* the drop stands */ }
        } else {
          // kosmos#7936: once, STILL_HELD_TELL_MS in, the sender hears it is still held and when it would drop; said after
          // this sweep's typing (review 2), only for a message still kept, so it never follows the message itself.
          if (short && now - from >= STILL_HELD_TELL_MS && !toldStill.has(e.id)
            && !(now - (stillTriedAt.get(String(e.id)) || -Infinity) < STILL_RETRY_MS)) due.push({ e, dropAt: new Date(from + INPUT_DROP_AFTER_MS).toISOString() });
          live.push(e);
        }
      }
      if (!live.length) continue;
      const card = resolveCard(roster, name);
      if (!card || !isReleased(card, roster, live)) continue;
      released = true;   // review 3: the box read clear this sweep, so it is not the reason for what is left
      let typedNow = 0;
      for (const e of live) {
        // Claimed by a run that outlived the guard: this agent waits, so nothing is typed ahead of it.
        if (claimedNow(e.id)) break;
        // Still kept (not typed or dropped meanwhile): checked just before typing. A file that cannot be read now stops
        // this agent's run (skipping one would type the next ahead of it).
        const kept = readEntries(name);
        if (!kept.ok) break;
        if (done.has(e.id) || !kept.entries.some((x) => x.id === e.id)) continue;
        if (typedNow >= PER_RUN) break;
        typedNow += 1;
        typing.set(e.id, Date.now());
        let v;
        // kosmos#8016: read just before typing, so a reply written while it waited is known.
        const te = withNewer(asTyped(e, wroteSince, maxText), kept.entries, maxText);   // kosmos#11563
        try { v = await deliver(name, te.envelope + keptNote(te), roster, te); } catch { v = null; } finally { typing.delete(e.id); }
        const state = v && v.state;
        if (state !== DELIVERY.PLACED && state !== DELIVERY.UNCONFIRMED) {
          try { if (onStuck) onStuck(e, v); } catch { /* it stays kept either way */ }
          break;
        }
        if (!remove(name, e.id)) done.add(e.id);
        toldStill.delete(e.id); stillTriedAt.delete(String(e.id));   // kosmos#7936: no longer kept, nothing to remember
        try { if (onDelivered) onDelivered(e, v); } catch { /* it was typed */ }
        /* #7212: why it was held, so the log says the true reason (a held input box is not a usage limit). */
        out.push({ name, id: e.id, state, why: heldWhy(e) });
        // Unconfirmed: it may still be in the composer; the next one waits a minute rather than type on top of it.
        if (state === DELIVERY.UNCONFIRMED) break;
      }
    } catch { /* this agent's messages stay for the next minute */ } finally {
      // kosmos#7936 review 2: only for a message still kept after this sweep's typing (typed or dropped meanwhile: none).
      if (due.length && onStillHeld && !released) {
        const still = readEntries(name);
        for (const d of due) {
          if (saidTo.has(String(d.e.from)) || !streakRoom(d.e.from)) continue;   // reviews 7-8
          if (!still.ok || done.has(d.e.id) || !still.entries.some((x) => x.id === d.e.id) || toldStill.has(d.e.id)) continue;
          toldStill.add(d.e.id); saidTo.add(String(d.e.from));
          try { onStillHeld(d.e, roster, d.dropAt); } catch { toldStill.delete(d.e.id); }
        }
      }
    }
  }
  return out;
}

/* A person's message row (slice 2b) whose new delivery could not be written yet (the thread's lock busy, or its file
   unreadable for a moment): kept here and written by the next sweep, so a row never says "Held" for a message that
   was typed or dropped. In memory only: a restart leaves such a row held (stated in the plan). */
const rowFixes = new Map();
function setRow(name, at, delivery, chat) {
  const key = String(name) + '\u0000' + String(at);
  let ok = false;
  try { ok = chat.updateDmDelivery(name, at, delivery); } catch { ok = false; }
  /* kosmos#7614 review 3: a row the person deleted has nothing to write to: no fix is kept for it. */
  if (ok || (typeof chat.dmRowGone === 'function' && chat.dmRowGone(name, at))) rowFixes.delete(key);
  else rowFixes.set(key, { name: String(name), at: String(at), delivery });
  return ok;
}
/* kosmos#7614: a row the person deleted has nothing left to write to: its kept fix is dropped. */
function forgetRow(name, at) { rowFixes.delete(String(name) + '\u0000' + String(at)); }
function rowFixFor(name, at) { return rowFixes.get(String(name) + '\u0000' + String(at)) || null; }
function hasRowFix(name, at) { return rowFixes.has(String(name) + '\u0000' + String(at)); }   // read by the tests
function retryRows(chat) {
  for (const f of [...rowFixes.values()]) setRow(f.name, f.at, f.delivery, chat);
}
/* The board's minute sweep, wired: `kosmos msg` messages (slice 2a) and a person's own messages (slice 2b, kind 'dm')
   are typed through the automatic gate, each as its own route types it, once chat.limitQueueReleased; a typed or
   dropped message is recorded where its sender looks (the message log and its sender's pane, or the person's
   conversation row), and a task message's in its task's conversation (#5842). */
/* kosmos#7406: whether this agent's kept queue holds a person's own message (a DM, or a task line they typed). */
function personsIn(name) {
  try { return list(name).some((x) => x && (x.kind === 'dm' || x.person === true)); } catch { return true; }   // unreadable: never hold a person's
}
function sweepHooks({ chat, messages }) {
  retryRows(chat);
  return {
    /* kosmos#7406: an agent's kept lines ask for the per-account cap (a usage limit resets a whole account at once, the
       burst the cap is for), except while the same agent's queue holds a person's message: the queue is in order and
       one held entry stops it. A person's own entry never asks for it. */
    deliver: (n, env, r, e) => (e && e.kind === 'dm' ? chat.deliverAutomaticAsync(n, e.text, r, e.envelope, (e.trailer || '') + keptNote(e)) : chat.deliverAutomaticAsync(n, env, r, undefined, undefined, (e && e.person === true) || personsIn(n) ? {} : { workCap: true })),
    resolveCard: chat.resolveCard, DELIVERY: chat.DELIVERY,
    // kosmos#8016: has the recipient written to the sender since? (messages.readLog is cached by the log's size and time.)
    wroteSince: (e) => wroteBackSince(messages.readLog(), e), maxText: chat.MAX_TEXT,
    /* #6774: a queue holding a message kept for a stuck input box waits for the box to read empty as well (the #6256
       rule: an unreadable box keeps them waiting). */
    isReleased: (card, roster, live) => chat.limitQueueReleased(card, roster)
      && (!Array.isArray(live) || !live.some((e) => e && e.input === true) || chat.inputBoxEmpty(card)),
    // A task line has no message-log row to point back at: the task's own conversation is its record (#5842).
    onDelivered: (e, v) => (e.kind === 'dm' ? setRow(e.to, e.at, v, chat) : e.kind === TASK_KIND ? messages.recordTaskLineOutcome(e, v) : messages.logHeldDelivered(e, v)),
    // A person's message the sweep could not type: its row stays held and says why (a menu up, no window), so it does
    // not read as merely waiting for the reset. Written straight, not retried: a later outcome replaces it anyway.
    onStuck: (e, v) => {
      if (e.kind !== 'dm') return;
      const because = String((v && v.because) || 'it could not be typed').replace(/^held: /, '');
      try { chat.updateDmDelivery(e.to, e.at, { state: 'held', stuck: because }); } catch { /* the row stays as it was */ }
    },
    onDropped: (e, r, short) => {
      if (e.kind === 'dm') { setRow(e.to, e.at, { state: chat.DELIVERY.COULD_NOT, because: 'Kosmos kept it for a day and could not type it' }, chat); return; }
      if (e.kind === TASK_KIND) { messages.tellTaskLineDropped(e, r).catch(() => { /* the drop stands */ }); return; }
      messages.tellHeldDropped(e, r, short).catch(() => { /* recorded */ });
    },
    /* kosmos#7936: a `kosmos msg` still held behind an input box (shortHold): its sender is told once, in its own pane.
       A notice that does not land calls forgetTold (see STILL_RETRY_MS and streakRoom). */
    onStillHeld: (e, r, dropAt) => {
      if (e.kind) return;
      inFlight(e.from, 1);   // review 9: counted against the sender's streak until it is answered
      messages.tellHeldStill(e, r, dropAt).then((v) => {
        inFlight(e.from, -1);
        if (!v || v.state !== chat.DELIVERY.PLACED) forgetTold(e.id);   // review 8: unconfirmed is not seen to land
      }).catch(() => { inFlight(e.from, -1); forgetTold(e.id); });
    },
    // Reviews 1-3: released on usage and sign-in, and the box reads text: the box is the only reason left.
    boxIsReason: (card, roster) => chat.limitQueueReleased(card, roster) && chat.inputBoxReads(card) === 'text',
  };
}

function resetForTests() { done.clear(); typing.clear(); rowFixes.clear(); toldStill.clear(); limitedSeen.clear(); stillTriedAt.clear(); stillInFlight.clear(); flushingSince = 0; }

module.exports = { heldForAgent, wroteBackSince, asTyped, withNewer, heldWhy, heldBehindInput, heldInputToSay, isFlushing, HELD_INPUT_RESAY_MS, deliveredLine, HELD_INPUT_SAY_MS, TASK_KIND, keptNote, isTyping, isDone, addOrWhy, readEntries, resetForTests, add, has, keptByKey, list, remove, names, flush, fileFor, dir, DROP_AFTER_MS, INPUT_DROP_AFTER_MS, STILL_HELD_TELL_MS, STILL_RETRY_MS, dropAfter, forgetTold, MAX_KEPT, MAX_PER_SENDER, PER_RUN, CLAIM_STALE_MS, sweepHooks, setRow, claim, release, settle, forgetRow, hasRowFix, rowFixFor };
