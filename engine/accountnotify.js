'use strict';

/**
 * #3723 slice 2: tell the person's project manager, once per incident, that an agent is stopped by
 * its account (out of usage or credits, or a sign-in that stopped working).
 *
 * Josh, 2026-09-25: "we should definitely have any project manager immediately surface that as
 * well as the agent that displays the message". The agent's own DM line is chat.withAccountRow;
 * this is the other half: a message typed into the MANAGER's conversation, so it tells the person.
 *
 * The rules, in the same shape as the #3410 self-heal sweep (engine/connlost-heal.js):
 *   - a problem counts once it is seen on SEEN_SWEEPS consecutive sweeps (a flicker is not one);
 *   - one message per incident, recorded in a small file under the data root, so a board restart
 *     does not send it again;
 *   - an incident ends when the agent has not had the problem for RESOLVED_MS, and only then can a
 *     new one be sent;
 *   - no message to a manager that is the agent itself, is not running, or has the same kind of
 *     account problem (it could not act on it either).
 * The manager is: profile.reportsTo when it names an agent on the board, else the default agent of
 * a project the agent is on (chat.defaultAgentFor: the member whose role reads like a manager).
 */

const fs = require('fs');
const path = require('path');
const { accountProblemOf } = require('./accountproblem');

const SEEN_SWEEPS = 2;
const RESOLVED_MS = 10 * 60 * 1000;

/* The incident record: { [sessionName]: { kind, seen, since, told, toldAt, manager, okSince } }. */
function bookPath(root) { return path.join(root || require('./store').ROOT, 'account-notices.json'); }
function readBook(file) {
  try { const b = JSON.parse(fs.readFileSync(file, 'utf8')); return b && typeof b === 'object' && !Array.isArray(b) ? b : {}; } catch { return {}; }
}
function writeBook(file, book) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(book, null, 2) + '\n');
    fs.renameSync(tmp, file);
    return true;
  } catch { return false; }
}

/**
 * The manager to tell about `card`, from the board's own cards. `lookups` supplies
 * reportsTo(sessionName) and projectsOf(sessionName) -> [[memberSessionName, ...], ...] and
 * roleOf(sessionName); each is injectable for tests.
 */
function managerFor(card, cards, lookups) {
  const me = card && card.sessionName;
  if (!me) return null;
  const onBoard = new Map((cards || []).filter((c) => c && c.sessionName).map((c) => [c.sessionName, c]));
  const usable = (s) => s && s !== me && onBoard.has(s) ? s : null;
  let to = null;
  try { to = usable(lookups.reportsTo(me)); } catch { to = null; }
  if (to) return to;
  let projects = [];
  try { projects = lookups.projectsOf(me) || []; } catch { projects = []; }
  for (const members of projects) {
    const others = (members || []).filter((s) => s !== me && onBoard.has(s));
    if (!others.length) continue;
    let pick = null;
    try { pick = require('./chat').defaultAgentFor(others.map((s) => ({ sessionName: s, role: lookups.roleOf(s) }))); } catch { pick = null; }
    if (usable(pick)) return pick;
  }
  return null;
}

function noticeText(card, problem) {
  const who = (card && (card.name || card.sessionName)) || 'An agent';
  return `[Kosmos] ${problem.text} Please tell the person now, in plain words, so they can fix it. ${who} cannot do any work until then.`;
}

/**
 * One sweep. `o`: { cards, lookups, deliver(session, text) -> {state}, DELIVERY, now, file, log }.
 * Returns the list of what it did, for the log and for tests.
 */
function sweepOnce(o) {
  const now = o.now == null ? Date.now() : o.now;
  const file = o.file || bookPath();
  const book = readBook(file);
  const cards = Array.isArray(o.cards) ? o.cards : [];
  const byName = new Map(cards.filter((c) => c && c.sessionName).map((c) => [c.sessionName, c]));
  const did = [];
  let changed = false;
  for (const card of cards) {
    if (!card || !card.sessionName) continue;
    const s = card.sessionName;
    const problem = accountProblemOf(card);
    const prev = book[s];
    if (!problem) {
      if (!prev) continue;
      const okSince = Number.isFinite(prev.okSince) ? prev.okSince : now;
      if (now - okSince >= RESOLVED_MS) { delete book[s]; did.push({ session: s, act: 'resolved' }); }
      else if (prev.okSince !== okSince) book[s] = { ...prev, okSince, seen: 0 };
      changed = true;
      continue;
    }
    const same = prev && prev.kind === problem.kind;
    const entry = same
      ? { ...prev, seen: (prev.seen || 0) + 1, okSince: null }
      : { kind: problem.kind, seen: 1, since: now, told: false, toldAt: null, manager: null, okSince: null };
    book[s] = entry;
    changed = true;
    if (entry.told || entry.seen < SEEN_SWEEPS) continue;
    const manager = managerFor(card, cards, o.lookups);
    const mCard = manager ? byName.get(manager) : null;
    const mProblem = mCard ? accountProblemOf(mCard) : null;
    // A board card is a live pane; `stopped` means no agent is running in it, so nobody would read it.
    if (!manager || !mCard || mCard.state === 'stopped' || (mProblem && mProblem.kind === problem.kind)) {
      did.push({ session: s, act: 'no-manager', manager: manager || null });
      continue;
    }
    let delivery = null;
    try { delivery = o.deliver(manager, noticeText(card, problem)); } catch { delivery = null; }
    // UNCONFIRMED may already have reached the manager: counted as told, so it is never sent twice.
    const placed = delivery && o.DELIVERY && (delivery.state === o.DELIVERY.PLACED || delivery.state === o.DELIVERY.UNCONFIRMED);
    if (placed) { book[s] = { ...entry, told: true, toldAt: now, manager }; }
    did.push({ session: s, act: placed ? 'told' : 'not-delivered', manager, delivery: delivery && delivery.state });
  }
  // Agents gone from the board are dropped from the record.
  for (const s of Object.keys(book)) if (!byName.has(s)) { delete book[s]; changed = true; }
  if (changed) writeBook(file, book);
  if (typeof o.log === 'function') for (const d of did) { try { o.log(d); } catch { /* best effort */ } }
  return did;
}

module.exports = { sweepOnce, managerFor, noticeText, bookPath, SEEN_SWEEPS, RESOLVED_MS };
