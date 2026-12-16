'use strict';
/*
 * kosmos#10251 (split from #9977 item 2): one phone notice a few days before an agent's Claude sign-in ends.
 *
 * The board already knows the date: the login notice (status.computeLoginAdvisories, #3532) reads each running agent's
 * refresh-token end and groups the agents by the login they share. Nothing told the phone, so a sign-in that ended
 * overnight stopped a fleet nobody had warned.
 *
 * The rules:
 *  - A login is told about once it has NOTICE_DAYS whole days or fewer left (loginexpiry.WARN_DAYS, so the phone speaks
 *    when the board's own notice turns to a warning) and has not ended. An ended login is not this notice's: an agent
 *    stopped by it is accountnotify's and the page's.
 *  - Once per login and end date: the book (signin-notices.json under the data root) keeps, per keychain service, the
 *    end date it told about, so a board restart does not send it again. A new sign-in moves the date, and the next
 *    approach of the new date is told again. The same record is kept in memory too, so a book that cannot be written
 *    repeats the notice at most once per board run.
 *  - An end date within SAME_END_MS of the told one is the same sign-in (kosmos#11234): a refresh can move it by milliseconds.
 *  - Recorded only when the notice was handed on (phonenotify.happened true). With phone notices off, nothing is
 *    recorded, so turning them on inside the window still gets the one notice.
 *  - One notice per login, under the first agent the reading lists for it (pane order). The phone's words name the date
 *    (phonenotice's `signin:` id); a phone that cannot ask shows the plain "<agent> needs you".
 * Pure: handed advisories, a book file, a clock and a notify function; the board's minute timer (server.js) wires it.
 */
const fs = require('fs');
const path = require('path');
const le = require('./loginexpiry');

const NOTICE_DAYS = le.WARN_DAYS;
/* A told date this long gone is dropped from the book, so it does not grow with every sign-in ever made. */
const FORGET_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
/* kosmos#11234: an end date within this of the told one is the same sign-in. The provider rewrites the credential when it
   refreshes and the end date can come back a few milliseconds off (46 ms on the fleet Mac, 12-15), which an exact compare
   read as a new sign-in and told the phone again. A real new sign-in moves the date by days, far past this. */
const SAME_END_MS = 60 * 60 * 1000;
function sameEnd(a, b) { return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < SAME_END_MS; }

/* service -> end date told, for this board run (kosmos#10251 review 1: an unwritable book must not repeat it). */
const toldThisRun = new Map();
function resetForTests() { toldThisRun.clear(); }

function bookPath(root) { return path.join(root || require('./store').ROOT, 'signin-notices.json'); }

/* { [service]: { endsAt: <ms>, toldAt: <ms> } }. A missing or unreadable file is an empty book. */
function readBook(file) {
  let b;
  try { b = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return {};
  const out = {};
  for (const [k, v] of Object.entries(b)) {
    if (v && Number.isFinite(v.endsAt) && Number.isFinite(v.toldAt)) out[k] = { endsAt: v.endsAt, toldAt: v.toldAt };
  }
  return out;
}
function writeBook(file, book) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    require('./store').saveFlushed(file, JSON.stringify(book, null, 2) + '\n');
    return true;
  } catch { return false; }
}

/** The event id for a notice: `signin:<end date ISO>:<session>` (phonenotice.parseId reads it back). */
function idFor(endsAt, session) { return 'signin:' + new Date(endsAt).toISOString() + ':' + session; }

/** Whether this advisory is one to tell about now. */
function due(adv, now) {
  if (!adv || typeof adv.service !== 'string' || !adv.service) return false;
  if (!Number.isFinite(adv.expiresAt) || adv.expiresAt <= now || adv.expired === true) return false;
  if (!Array.isArray(adv.agents) || !adv.agents.length || typeof adv.agents[0] !== 'string' || !adv.agents[0]) return false;
  return le.daysLeftOf(adv.expiresAt, now) <= NOTICE_DAYS;
}

/**
 * One look. `advisories`: status loginAdvisories (null when not read: nothing is done). `notify(event)` sends and
 * returns whether it was handed on. Returns the list of what it did: { service, session, act: 'told' | 'not-sent' }.
 * Never throws.
 */
function sweepOnce({ advisories, file = bookPath(), now = Date.now(), notify, log } = {}) {
  const done = [];
  if (!Array.isArray(advisories) || typeof notify !== 'function') return done;
  try {
    const book = readBook(file);
    let changed = false;
    for (const [k, v] of Object.entries(book)) {
      if (now - v.endsAt > FORGET_AFTER_MS) { delete book[k]; changed = true; }
    }
    for (const adv of advisories) {
      if (!due(adv, now)) continue;
      const told = book[adv.service];
      if (told && sameEnd(told.endsAt, adv.expiresAt)) {
        // the same sign-in: keep its current exact date, so a slow drift is measured from the latest reading
        if (told.endsAt !== adv.expiresAt) { told.endsAt = adv.expiresAt; changed = true; }
        toldThisRun.set(adv.service, adv.expiresAt);
        continue;
      }
      if (sameEnd(toldThisRun.get(adv.service), adv.expiresAt)) { toldThisRun.set(adv.service, adv.expiresAt); continue; }
      const session = adv.agents[0];
      const agent = Array.isArray(adv.names) && typeof adv.names[0] === 'string' && adv.names[0] ? adv.names[0] : session;
      const id = idFor(adv.expiresAt, session);
      let sent = false;
      try { sent = notify({ kind: 'needs_you', signin: true, id, agent, session, project: null }) === true; } catch { sent = false; }
      if (sent) {
        toldThisRun.set(adv.service, adv.expiresAt);
        book[adv.service] = { endsAt: adv.expiresAt, toldAt: now };
        changed = true;
      }
      const r = { service: adv.service, session, act: sent ? 'told' : 'not-sent' };
      done.push(r);
      if (sent && typeof log === 'function') { try { log(r, adv); } catch { /* a log line never costs the notice */ } }
    }
    if (changed) writeBook(file, book);
  } catch { /* best-effort */ }
  return done;
}

/**
 * The board's minute tick (server.js), with its dependencies handed in so a test runs the same wiring. `m`:
 * { allowed() -> bool, env, roster() -> Promise<array|null>, advisories() -> array|null, happened(event) -> bool,
 *   remember(session, id), log(line), file, now() }. Returns what sweepOnce did, or null when it did not look.
 */
async function tick(m) {
  if (!m.allowed() || (m.env && m.env.AGENT_WORKFORCE_SIGNIN_NOTICE_OFF === '1')) return null;
  const cards = await m.roster();   // a fresh reading first, so the kept notices are this minute's
  if (!Array.isArray(cards)) return null;
  const now = typeof m.now === 'function' ? m.now() : Date.now();
  return sweepOnce({
    advisories: m.advisories(now),
    ...(m.file ? { file: m.file } : {}),
    now,
    notify: (event) => {
      const sent = m.happened(event) === true;
      if (sent) { try { m.remember(event.session, event.id); } catch { /* the push went; its ack record is best-effort */ } }
      return sent;
    },
    log: (r, adv) => m.log(`signin-notice: told the phone that ${r.session}'s Claude sign-in ends ${new Date(adv.expiresAt).toISOString()}`),
  });
}

/** The words the phone shows for a `signin:` notice, from the end date in its id alone. Nothing checks the id against
 *  a reading, so the words are only as true as the id: the board makes its own ids, and the phone asks with them. */
function words(endsAtIso, { timeZone } = {}) {
  const t = Date.parse(endsAtIso);
  if (!Number.isFinite(t)) return null;
  let when;
  try {
    when = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short', ...(timeZone ? { timeZone } : {}) }).format(new Date(t));
  } catch { return null; }
  return 'Its Claude sign-in ends ' + when + '. Sign in again before then (Settings, AI Models), or its work stops.';
}

module.exports = { NOTICE_DAYS, FORGET_AFTER_MS, SAME_END_MS, bookPath, readBook, idFor, due, sweepOnce, tick, words, resetForTests };
