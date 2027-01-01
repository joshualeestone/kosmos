'use strict';
/* kosmos#11037: an agent's own reminders ("remind me at <time>"), instead of a task made only to be held --until.

   A reminder belongs to the agent that set it, by its name. It holds a due time, a line of text, when it was set, and
   its state: pending until it fires; fired once it is typed into the agent's session; missed when MAX_TRIES deliveries
   reached nothing, or when it is still undelivered a day after its time. A fired or missed reminder is kept for KEEP_DONE_MS so `kosmos remind list` can say what happened,
   then dropped by the next write.

   The file is ROOT/reminders.json, { [agentName]: { next: <n>, list: [{ id, at, text, setAt, state, tries, doneAt }] } },
   read and written the way roomarchive.json is: null-prototype tables, an atomic 0600 write, a file
   that does not parse copied aside by a writer. It lives on disk, so a board restart or the agent's own loses nothing.

   kosmos#11899: a reminder can also be an ASK, set by another agent's task message (`kosmos task message --to <agent>
   --due <when>`) in the asked agent's list. It carries ask: { from, project, task }, has its own cap (MAX_ASKS, so asks
   never use up an agent's own reminders), and is dropped without a line when the asked agent has written in that task
   since it was set (the sweep's `answered`). */
const fs = require('fs');
const path = require('path');
const store = require('./store');

const MAX_PENDING = 20;
const MAX_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;
const TEXT_MAX = 300;
const MAX_TRIES = 3;
const KEEP_DONE_MS = 24 * 60 * 60 * 1000;
const ID = /^r[1-9]\d{0,8}$/;
const STATES = new Set(['pending', 'fired', 'missed']);
const NAME_MAX = 80;
const MAX_ASKS = 20;
const MAX_ASKS_FROM = 5;   // kosmos#11899: how many of an agent's waiting asks one asker can hold

function fileFor() { return path.join(store.ROOT, 'reminders.json'); }
const SET_ASIDE = Symbol('setAside');

const iso = (v) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(Date.parse(v)).toISOString() : null);

function cleanOne(r) {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !ID.test(r.id)) return null;
  const at = iso(r.at);
  if (!at || typeof r.text !== 'string' || !r.text) return null;
  const state = STATES.has(r.state) ? r.state : 'pending';
  const ask = askOf(r.ask);
  return {
    id: r.id, at, text: r.text.slice(0, TEXT_MAX), setAt: iso(r.setAt), state,
    tries: Number.isInteger(r.tries) && r.tries >= 0 ? r.tries : 0,
    doneAt: state === 'pending' ? null : iso(r.doneAt),
    ...(ask ? { ask } : {}),
  };
}

/* kosmos#11899: an ask's own fields, or null when they do not read cleanly (the row is then an ordinary reminder). */
function askOf(a) {
  if (!a || typeof a !== 'object') return null;
  const ok = (v) => typeof v === 'string' && v.length > 0 && v.length <= NAME_MAX && !/[\p{Cc}\p{Cf}]/u.test(v);
  if (!ok(a.from) || !ok(a.project) || !Number.isInteger(a.task) || a.task < 1) return null;
  return { from: a.from, project: a.project, task: a.task };
}

/* A reader gets an empty table for a file that is missing, unreadable or unparseable (no reminders). With
   { strict: true } (the writers): an unreadable file throws, so nothing changes; one that does not parse is copied to
   reminders.json.broken-<time> and replaced by the write. An entry that does not read cleanly is left out. */
function readAll({ strict = false, now = Date.now() } = {}) {
  const out = Object.create(null);
  try {
    let raw;
    try { raw = fs.readFileSync(fileFor(), 'utf8'); } catch (err) { if (err && err.code === 'ENOENT') return out; throw err; }
    let got;
    try {
      got = JSON.parse(raw);
      if (!got || typeof got !== 'object' || Array.isArray(got)) throw new Error('reminders.json is not a table');
    } catch (err) {
      if (strict) { fs.copyFileSync(fileFor(), fileFor() + '.broken-' + now); out[SET_ASIDE] = true; return out; }
      throw err;
    }
    for (const name of Object.keys(got)) {
      const v = got[name];
      if (!name || name.length > NAME_MAX || !v || typeof v !== 'object' || !Array.isArray(v.list)) continue;   // an empty list keeps its counter
      const list = v.list.map(cleanOne).filter(Boolean);
      const top = list.reduce((m, r) => Math.max(m, Number(r.id.slice(1))), 0);
      out[name] = { next: Number.isInteger(v.next) && v.next > top ? v.next : top + 1, list };
    }
  } catch (err) { if (strict) throw err; }
  return out;
}

function writeAll(all, now = Date.now()) {
  const file = fileFor();
  const kept = Object.create(null);
  for (const name of Object.keys(all)) {
    // A done reminder is kept a day for `remind list`, then dropped here.
    const list = all[name].list.filter((r) => r.state === 'pending' || Date.parse(r.doneAt) >= now - KEEP_DONE_MS);   // no doneAt: gone
    kept[name] = { next: all[name].next, list };   // kept when empty too, so an id is never given out twice
  }
  if (!Object.keys(kept).length) { fs.rmSync(file, { force: true }); return; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  require('./securewrite').writeSecret(file, JSON.stringify(kept), 0o600, { atomicOnly: true });
}

/* When a reminder is due, from what the caller sent: { in: '20m' | '2h' | '3d' } counted from the board's clock, or
   { at: <ISO> }: a date-time with its zone, or (kosmos#11608) one with none, read in this computer's zone as
   task wake --at reads it. Returns { ok, at }, with zoneAssumed when it had no zone, or { ok: false, because }. */
function dueOf(when, now = Date.now()) {
  if (!when || typeof when !== 'object' || Array.isArray(when)) return { ok: false, because: 'say when: in 20m, in 2h, in 3d, or a time like 2026-12-14T15:00-06:00' };
  let at;
  if (typeof when.in === 'string') {
    const m = /^([1-9]\d{0,4})(m|h|d)$/.exec(when.in.trim());
    if (!m) return { ok: false, because: 'a reminder in some time reads like 20m, 2h or 3d' };
    at = now + Number(m[1]) * { m: 60e3, h: 3600e3, d: 86400e3 }[m[2]];
  } else if (typeof when.at === 'string') {
    const raw = when.at.trim();
    const local = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(raw);
    if (local) {
      const [y, mo, d, h, mi] = local.slice(1).map(Number);
      // A time the clock passes twice (the night it goes back) is the first of the two; the reply names its offset.
      const t = new Date(y, mo - 1, d, h, mi, 0, 0);
      // Date rolls 2026-02-30 to March 2 and 24:00 to the next day, so a moved date is refused here.
      if (!(t.getFullYear() === y && t.getMonth() === mo - 1 && t.getDate() === d)) return { ok: false, because: 'that is not a real date and time' };
      if (!(h < 24 && mi < 60)) return { ok: false, because: 'that is not a real date and time' };
      // A real date whose hour the clock skips (the night it goes forward) would be moved an hour on; refuse it instead.
      if (!(t.getHours() === h && t.getMinutes() === mi)) return { ok: false, because: 'that time does not happen on this computer: the clock skips it that night' };
      const checked = bounds(t.getTime(), now);
      return checked.ok ? { ...checked, zoneAssumed: zoneOf(t.getTime()) } : checked;
    }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
      return { ok: false, because: 'a reminder time is a date and a time of day, like 2026-12-14T15:00 (this computer\'s zone, no seconds) or 2026-12-14T15:00-06:00' };
    }
    // A real date and time: Date.parse rolls 2026-02-30 to March 2 and T24:00 to the next day, silently.
    const [y, mo, d, h, mi] = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/i.exec(raw).slice(1).map(Number);
    const u = new Date(Date.UTC(y, mo - 1, d, h, mi));
    if (!(u.getUTCFullYear() === y && u.getUTCMonth() === mo - 1 && u.getUTCDate() === d && u.getUTCHours() === h && u.getUTCMinutes() === mi)) {
      return { ok: false, because: 'that is not a real date and time' };
    }
    at = Date.parse(raw);
    if (!Number.isFinite(at)) return { ok: false, because: 'that is not a real date and time' };
  } else {
    return { ok: false, because: 'say when: in 20m, in 2h, in 3d, or a time like 2026-12-14T15:00-06:00' };
  }
  return bounds(at, now);
}

/* A due time in the future and at most 30 days ahead, as { ok, at } in ISO, or why not. */
function bounds(at, now) {
  if (!Number.isFinite(at) || at <= now) return { ok: false, because: 'that time has already passed' };
  if (at - now > MAX_AHEAD_MS) return { ok: false, because: 'a reminder can be at most 30 days ahead' };
  return { ok: true, at: new Date(at).toISOString() };
}

/* kosmos#11608: the zone a zoneless time was read in, as the reply names it: "America/Chicago, UTC-06:00" (the offset
   at that moment, so a time across a clock change says the offset it gets). Only the offset when the name is unknown. */
function zoneOf(at) {
  const off = -new Date(at).getTimezoneOffset();
  const abs = Math.abs(off);
  const utc = 'UTC' + (off < 0 ? '-' : '+') + String(Math.floor(abs / 60)).padStart(2, '0') + ':' + String(abs % 60).padStart(2, '0');
  let name = '';
  try { name = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { name = ''; }
  return name ? name + ', ' + utc : utc;
}

/* The text as one line: control characters and line breaks become spaces (it is typed into a session as one line). */
function textOf(raw) {
  if (typeof raw !== 'string') return { ok: false, because: 'a reminder needs its text' };
  const t = raw.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return { ok: false, because: 'a reminder needs its text' };
  if (t.length > TEXT_MAX) return { ok: false, because: `a reminder's text can be at most ${TEXT_MAX} characters (this one is ${t.length})` };
  return { ok: true, text: t };
}

/** Set one for `name`. Returns { ok, reminder } or { ok: false, because }. Throws when the file cannot be read. */
function add(name, { when, text } = {}, now = Date.now()) {
  if (typeof name !== 'string' || !name || name.length > NAME_MAX) return { ok: false, because: 'Kosmos could not tell which agent this is' };
  const due = dueOf(when, now);
  if (!due.ok) return due;
  const words = textOf(text);
  if (!words.ok) return words;
  const all = readAll({ strict: true, now });
  const mine = all[name] || { next: 1, list: [] };
  if (mine.list.filter((r) => r.state === 'pending' && !r.ask).length >= MAX_PENDING) {
    return { ok: false, because: `you already have ${MAX_PENDING} reminders waiting; cancel one first` };
  }
  const reminder = { id: 'r' + mine.next, at: due.at, text: words.text, setAt: new Date(now).toISOString(), state: 'pending', tries: 0, doneAt: null };
  all[name] = { next: mine.next + 1, list: mine.list.concat(reminder) };
  writeAll(all, now);
  return due.zoneAssumed ? { ok: true, reminder, zoneAssumed: due.zoneAssumed } : { ok: true, reminder };
}

/** kosmos#11899: an ask for `name`, set by `from`'s task message on `project` task `task`, due `when`; `words` is the
 * message, kept as the start of the line. `answered(name, r)` (the sweep's check) is asked only when a cap is reached,
 * to take out asks already answered first. Returns { ok, reminder } or { ok: false, because }. Throws when the file
 * cannot be read. */
function addAsk(name, { when, from, project, task, words, answered } = {}, now = Date.now()) {
  if (typeof name !== 'string' || !name || name.length > NAME_MAX) return { ok: false, because: 'Kosmos could not tell which agent was asked' };
  const ask = askOf({ from, project, task });
  if (!ask) return { ok: false, because: 'Kosmos could not tell who asked, or on which task' };
  const due = dueOf(when, now);
  if (!due.ok) return due;
  // The asker's words in quotes, with no quote of their own, so they cannot read as Kosmos's words in the typed line.
  const said = String(words == null ? '' : words).replace(/[\p{Cc}\p{Cf}\u2028\u2029"]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const head = ask.from + ' asked you in task ' + ask.task + ' of ' + ask.project + ' to answer by then';
  let text = head + (said ? ': "' + said + '"' : '');
  if (text.length > TEXT_MAX) {
    text = text.slice(0, TEXT_MAX - 4);
    if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1);
    text += '..."';
  }
  const all = readAll({ strict: true, now });
  let mine = all[name] || { next: 1, list: [] };
  const waiting = () => mine.list.filter((r) => r.state === 'pending' && r.ask);
  const full = () => waiting().length >= MAX_ASKS || waiting().filter((r) => r.ask.from === ask.from).length >= MAX_ASKS_FROM;
  if (full() && typeof answered === 'function') {
    const done = (r) => { try { return answered(name, r) === true; } catch { return false; } };
    mine = { ...mine, list: mine.list.filter((r) => !(r.state === 'pending' && r.ask && done(r))) };
  }
  if (waiting().length >= MAX_ASKS) return { ok: false, because: `${name} already has ${MAX_ASKS} asks waiting` };
  if (waiting().filter((r) => r.ask.from === ask.from).length >= MAX_ASKS_FROM) {
    return { ok: false, because: `${name} already has ${MAX_ASKS_FROM} asks from ${ask.from} waiting` };
  }
  const reminder = { id: 'r' + mine.next, at: due.at, text, setAt: new Date(now).toISOString(), state: 'pending', tries: 0, doneAt: null, ask };
  all[name] = { next: mine.next + 1, list: mine.list.concat(reminder) };
  writeAll(all, now);
  return due.zoneAssumed ? { ok: true, reminder, zoneAssumed: due.zoneAssumed } : { ok: true, reminder };
}

/* kosmos#11899: take out one pending ask that was answered (the sweep's `answered`), as cancel does: no line, no state
   kept. True when it was taken out. Throws when the file cannot be read. */
function dropAnswered(name, id, now = Date.now()) {
  const all = readAll({ strict: true, now });
  const mine = all[String(name)];
  const r = mine && mine.list.find((x) => x.id === id);
  if (!r || r.state !== 'pending' || !r.ask) { if (all[SET_ASIDE]) writeAll(all, now); return false; }
  mine.list = mine.list.filter((x) => x !== r);
  writeAll(all, now);
  return true;
}

/** `name`'s reminders, soonest first: pending ones, then those done in the last day. Never throws. */
function listFor(name, now = Date.now()) {
  const mine = readAll()[String(name)];
  if (!mine) return [];
  const pending = mine.list.filter((r) => r.state === 'pending').sort((a, b) => a.at.localeCompare(b.at));
  const done = mine.list.filter((r) => r.state !== 'pending' && Date.parse(r.doneAt) >= now - KEEP_DONE_MS)
    .sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  return pending.concat(done);
}

/** Cancel one of `name`'s pending reminders. { ok, cancelled: true|false, because? }. Throws when unreadable. */
function cancel(name, id, now = Date.now()) {
  if (typeof id !== 'string' || !ID.test(id)) return { ok: false, because: 'that is not a reminder id (they look like r12)' };
  const all = readAll({ strict: true, now });
  const mine = all[String(name)];
  const r = mine && mine.list.find((x) => x.id === id);
  if (all[SET_ASIDE] && (!r || r.state !== 'pending')) writeAll(all, now);   // a broken file set aside is replaced, as roomarchive
  if (!r) return { ok: true, cancelled: false, because: 'you have no reminder ' + id };
  if (r.state !== 'pending') return { ok: true, cancelled: false, because: 'reminder ' + id + ' has already ' + (r.state === 'fired' ? 'fired' : 'been tried and missed') };
  mine.list = mine.list.filter((x) => x !== r);
  writeAll(all, now);
  return { ok: true, cancelled: true };
}

/** Every pending reminder whose time has come: [{ name, reminder }], oldest due first. Never throws. */
function due(now = Date.now()) {
  const all = readAll();
  const out = [];
  for (const name of Object.keys(all)) {
    for (const r of all[name].list) if (r.state === 'pending' && Date.parse(r.at) <= now) out.push({ name, reminder: r });
  }
  return out.sort((a, b) => a.reminder.at.localeCompare(b.reminder.at));
}

/* After one delivery attempt: reached ends it as fired; not reached counts a try, and the MAX_TRIES-th ends it as
   missed. Returns the new state, or null when the reminder is gone (cancelled meanwhile). Throws when unreadable. */
function recordTry(name, id, reached, now = Date.now(), { giveUp = false } = {}) {
  const all = readAll({ strict: true, now });
  const mine = all[String(name)];
  const r = mine && mine.list.find((x) => x.id === id);
  if (!r || r.state !== 'pending') { if (all[SET_ASIDE]) writeAll(all, now); return null; }
  if (reached) { r.state = 'fired'; r.doneAt = new Date(now).toISOString(); }
  else {
    r.tries += 1;
    if (giveUp || r.tries >= MAX_TRIES) { r.state = 'missed'; r.doneAt = new Date(now).toISOString(); }
  }
  writeAll(all, now);
  return r.state;
}

/** Remove everything `name` had (the agent was removed). Throws when unreadable. */
function clearAgent(name, { caseBlind = false } = {}) {
  const all = readAll({ strict: true });
  const want = String(name);
  /* caseBlind: on a case-blind disk a delete can be asked as 'miles' for Miles (delete-leftover #5003), and two agents
     there cannot differ only in case. */
  const hits = Object.keys(all).filter((k) => (caseBlind ? k.toLowerCase() === want.toLowerCase() : k === want));
  if (!hits.length) { if (all[SET_ASIDE]) writeAll(all); return { ok: true, cleared: false }; }
  for (const k of hits) delete all[k];
  writeAll(all);
  return { ok: true, cleared: true };
}

const SETTLED_MS = 50 * 1000;   // as holdstale and missedtell: typed only into an agent seen idle this long
const SEEN_GAP_MS = 90 * 1000;

function agoWords(at, now) {
  const m = Math.max(1, Math.round((now - at) / 60e3));
  if (m < 120) return m + (m === 1 ? ' minute' : ' minutes');
  const h = Math.round(m / 60);
  return h < 48 ? h + ' hours' : Math.round(h / 24) + ' days';
}

/* kosmos#11374: a card a reminder may be typed into: idle, or waiting by the agent's own report (blocked, or a question
   for the person) with its screen at its prompt. An agent moves on to other work while it waits, and its reminder is how
   it comes back, so the wait must not hold it. Not a prompt on its screen (a permission, a menu): the line would answer
   it. A remembered screen waits for a fresh look, as the idle test does. */
function tellableCard(c) {
  if (require('./taskwake').tellableCard(c)) return true;   // idle, or blocked at its prompt (kosmos#8669)
  return Boolean(c && c.sessionName && c.isNamedOurs === true && c.state === 'needs_you'
    && 'askingAtPrompt' in c && c.askingAtPrompt === true
    && !require('./status').stateIsRemembered(c) && !(c.swarm && c.swarm.active === false));
}

/* kosmos#12121: why a running agent's card cannot take a reminder now, in the words the board log and kosmos remind list
   show: the card's state is named beside the reason, and for blocked or needs_you where to read what it waits on. */
function untellableWhy(card) {
  const st = card && typeof card.state === 'string' ? card.state : '';
  const report = st === 'blocked' || st === 'needs_you' ? ', kosmos report show says on what' : '';
  return 'the agent is not at its prompt, or cannot be typed into' + (st ? ' (its card reads ' + st + report + ')' : '');
}

/* The line typed into the agent. It starts with "Kosmos:", so a reminder's text can never be read as a slash command. */
function lineFor(r, now = Date.now(), card = null) {
  const set = Date.parse(r.setAt);
  const t = textOf(String(r.text || '').slice(0, TEXT_MAX));   // again here: a row read from disk is typed only as one line
  const ask = askOf(r.ask);
  if (ask) {
    // kosmos#11899: an ask is due and its agent has not written in the task since. The words name the task to answer in.
    const where = textOf(ask.project + ' ' + ask.task).text;
    return 'Kosmos: an ask is due' + (Number.isFinite(set) ? ', set ' + agoWords(set, now) + ' ago' : '') + ' (' + r.id + '): ' + (t.ok ? t.text : '(no text)')
      + (t.ok && /[.!?]$/.test(t.text) ? '' : '.') + ' Answer it in the task: kosmos task message ' + where + ' "<your answer>"'
      + (card && card.state === 'needs_you' ? ' (Your question to the person is still open; this is not their answer.)' : '');
  }
  return 'Kosmos: a reminder you set' + (Number.isFinite(set) ? ' ' + agoWords(set, now) + ' ago' : '') + ' (' + r.id + '): ' + (t.ok ? t.text : '(no text)')
    // Said last, so the reminder's own words come first: the line must not read as the person's answer.
    + (card && card.state === 'needs_you' ? ' (Your question to the person is still open; this is not their answer.)' : '');
}

/**
 * One pass, run by the board's minute tick. o = { now, roster, allowed (Kosmos may type into agents), deliver(session,
 * text, roster) -> { state, held?, busy? }, DELIVERY, idleSince(session), idleSeen (Map), log }.
 * Each due reminder is typed once into its agent's session, at most one line per agent per pass, only into an agent
 * that is running, at its prompt (tellableCard) and settled. Not counted against Agent Communication's hourly limit: an
 * agent's own reminder is a line it asked for, bounded by MAX_PENDING; an ask (kosmos#11899) is bounded by MAX_ASKS and
 * MAX_ASKS_FROM. A delivery that reached nothing counts a try (recordTry).
 * `fired` (a Set kept by the caller across passes) holds each reminder typed whose fired state could not be saved yet,
 * so it is not typed again every minute (as holdstale's book); its key is dropped once the save succeeds. A delivery the board held back on purpose
 * (quiet hours, the usage cap, or any held or busy answer) counts no try: the reminder waits for the next pass.
 * Returns { results }. Never throws.
 */
function sweep(o = {}) {
  const results = [];
  try {
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    const owed = due(now);
    const cards = new Map((Array.isArray(o.roster) ? o.roster : []).filter((a) => a && a.sessionName).map((a) => [a.sessionName, a]));
    const seen = o.idleSeen instanceof Map ? o.idleSeen : new Map();
    for (const [sn, c] of cards) {
      if (!tellableCard(c)) { seen.delete(sn); continue; }
      const e = seen.get(sn);
      seen.set(sn, e && now - e.at <= SEEN_GAP_MS ? { since: e.since, at: now } : { since: now, at: now });
    }
    if (!owed.length) return { results };
    const typedTo = new Set();
    const fired = o.fired instanceof Set ? o.fired : new Set();
    const D = o.DELIVERY || {};
    for (const { name, reminder } of owed) {
      const item = { name, id: reminder.id };
      const key = name + '#' + reminder.id + '#' + reminder.setAt;   // setAt: an id comes back after clearAgent frees the name
      try {
        if (fired.has(key)) {
          try { recordTry(name, reminder.id, true, now); fired.delete(key); } catch { /* still unsaved: held again next pass */ }
          results.push({ ...item, act: 'held', because: 'already typed; its mark could not be saved' });
          continue;
        }
        /* kosmos#11899: an ask its agent has answered in the task since it was set is taken out, with no line. */
        if (reminder.ask && typeof o.answered === 'function') {
          let done = false;
          try { done = o.answered(name, reminder) === true; } catch { done = false; }   // unknown: not answered, the line goes
          if (done) {
            const gone = dropAnswered(name, reminder.id, now);
            results.push({ ...item, act: 'answered', dropped: gone });
            continue;
          }
        }
        /* A reminder its agent could not take for a whole day (it was stopped or removed) is missed, not typed late. */
        if (now - Date.parse(reminder.at) > KEEP_DONE_MS) {
          const after = recordTry(name, reminder.id, false, now, { giveUp: true });
          results.push({ ...item, act: 'missed', because: 'not delivered within a day of its time', state: after });
          continue;
        }
        if (reminder.ask && typeof o.held === 'function') {
          let wait = false;
          try { wait = o.held(name, reminder) === true; } catch { wait = false; }
          if (wait) { results.push({ ...item, act: 'held', because: 'its project is paused, or the agent is switched off in it' }); continue; }
        }
        if (o.allowed !== true) { results.push({ ...item, act: 'held', because: 'Kosmos does not type into agents now' }); continue; }
        const card = cards.get(name);
        if (!card) { results.push({ ...item, act: 'held', because: 'the agent is not running' }); continue; }
        if (!tellableCard(card)) { results.push({ ...item, act: 'held', because: untellableWhy(card) }); continue; }
        /* kosmos#8581, as missedtell: also an agent another sweep typed into this last minute (o.recentTyped, session -> ms). */
        const typedRecently = o.recentTyped instanceof Map && now - (Number(o.recentTyped.get(name)) || -Infinity) < 60 * 1000;
        if (typedTo.has(name) || typedRecently) { results.push({ ...item, act: 'held', because: 'one line to an agent per minute' }); continue; }
        let since = null;
        if (typeof o.idleSince === 'function') { try { since = o.idleSince(name); } catch { since = null; } }
        if (!Number.isFinite(since)) { const idle = seen.get(name); since = idle ? idle.since : null; }
        if (!Number.isFinite(since) || now - since < SETTLED_MS) { results.push({ ...item, act: 'held', because: 'the agent has only just gone idle' }); continue; }
        typedTo.add(name);
        seen.delete(name);
        let state = null;
        let wait = false;
        try { const r = o.deliver(name, lineFor(reminder, now, card), o.roster); state = r && r.state; wait = Boolean(r && (r.held === true || r.busy === true || r.quiet === true || r.capped === true)); }
        catch { state = D.UNCONFIRMED != null ? D.UNCONFIRMED : 'unconfirmed'; }   // a throw may have arrived: fired, never retyped
        if (wait) { results.push({ ...item, act: 'held', because: 'the agent cannot take a line just now', delivery: state }); continue; }
        const reached = (D.PLACED != null && state === D.PLACED) || (D.UNCONFIRMED != null && state === D.UNCONFIRMED);
        if (reached) fired.add(key);
        const after = recordTry(name, reminder.id, reached, now);
        fired.delete(key);   // saved: the file says fired now, so the mark is not needed
        results.push({ ...item, act: 'tell', reached, delivery: state, state: after });
        if (typeof o.log === 'function') { try { o.log({ name, id: reminder.id, reached, delivery: state, state: after }); } catch { /* never breaks a pass */ } }
      } catch (err) {
        results.push({ ...item, act: 'error', because: String((err && err.message) || err) });
      }
    }
  } catch { /* never throws: a pass is best-effort */ }
  return { results };
}

/* kosmos#12121: the board's log line for a due reminder the sweep did not type, and why. Before this, only a typed line
   was logged. `said` (a Map kept by the caller across passes, "name#id" -> { because, since, logged, loggedAt }) holds
   each held reminder's current reason and when it began, updated every pass, and, apart from it, the reason last logged:
   a line is logged once per reason, and on a change only once HELD_LINE_GAP_MS has passed since the last line, so an
   agent that flips between two reasons every minute cannot fill the log. A missed reminder is logged at once.
   Keys for reminders no longer in this pass's results are dropped. With no `said`, the module's own book is used, which
   heldFor reads for kosmos remind list (GET /api/remind). */
const HELD_LINE_GAP_MS = 10 * 60 * 1000;
const HELD_BOOK = new Map();
function heldLines(results, said, now = Date.now()) {
  const out = [];
  const book = said instanceof Map ? said : HELD_BOOK;
  const seen = new Set();
  for (const x of Array.isArray(results) ? results : []) {
    if (!x || typeof x.name !== 'string' || typeof x.id !== 'string') continue;
    const key = x.name + '#' + x.id;
    seen.add(key);
    if (x.act !== 'held' && x.act !== 'missed' && x.act !== 'error') { book.delete(key); continue; }
    const because = String(x.because || 'no reason given').replace(/\s+/g, ' ').trim().slice(0, 300);   // one line, as the CLIs print it
    const last = book.get(key);
    const e = last && last.because === because ? last : { because, since: now, logged: last ? last.logged : null, loggedAt: last ? last.loggedAt : null };
    book.set(key, e);
    if (e.logged === because) continue;
    if (e.logged !== null && x.act !== 'missed' && now - e.loggedAt < HELD_LINE_GAP_MS) continue;
    e.logged = because;
    e.loggedAt = now;
    out.push('reminder: ' + x.id + ' to ' + x.name + ' ' + x.act + ': ' + because + (x.delivery ? ' delivery=' + x.delivery : '') + '\n');
  }
  for (const key of [...book.keys()]) if (!seen.has(key)) book.delete(key);
  return out;
}

/* kosmos#12121: the sweep's current reason for holding one due reminder, { because, since } (since: ISO, when that reason
   began), or null when the sweep has not held it (not due yet, typed, or the board was restarted since, which empties the
   book until the next pass). Read by GET /api/remind for kosmos remind list. */
function heldFor(name, id) {
  const e = HELD_BOOK.get(String(name) + '#' + String(id));
  return e ? { because: e.because, since: new Date(e.since).toISOString() } : null;
}

/* kosmos#12121: one minute pass of the board's reminder tick (server.js remindTick): nothing due empties the held book and
   does nothing else; otherwise o.before() (the gates that need the board: allowed, roster), then sweep, then its held
   lines. Returns { results, lines }; the caller writes the lines. Never throws. */
function pass(o = {}) {
  try {
    const now = Number.isFinite(o.now) ? o.now : Date.now();
    if (!due(now).length) { heldLines([], undefined, now); return { results: [], lines: [] }; }
    const extra = typeof o.before === 'function' ? o.before() : {};
    const swept = sweep({ ...o, ...extra, now });
    return { results: swept.results, lines: heldLines(swept.results, undefined, now) };
  } catch { return { results: [], lines: [] }; }
}

module.exports = { pass, untellableWhy, heldLines, heldFor, HELD_LINE_GAP_MS, addAsk, dropAnswered, askOf, MAX_ASKS, MAX_ASKS_FROM, lineFor, tellableCard, sweep, SETTLED_MS, MAX_PENDING, MAX_AHEAD_MS, TEXT_MAX, MAX_TRIES, KEEP_DONE_MS, ID, fileFor, readAll, dueOf, zoneOf, textOf, add, listFor, cancel, due, recordTry, clearAgent };
