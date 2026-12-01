'use strict';
/**
 * kosmos#8048: which account each running agent of ours is on when Kosmos did not start it.
 *
 * The board takes an agent's account from its Kosmos startup job. An agent started some other way (a person's own
 * launcher) has no job, so the walk skipped it: an account with nine such agents read as empty, and its usage was never
 * asked (measured 2026-11-30: the account every working agent was on had last been asked two days before).
 *
 * This reads the account from the agent's own session (its process's CLAUDE_CONFIG_DIR, the reader status.js already has
 * for a login), one at a time and without holding the board's thread, on the usage poll's timer. Nothing is written, and
 * nothing here moves anyone: such an agent is never on the mover's list, since Kosmos has no job to change.
 *
 * Three answers for an agent: an account folder (null: the default account), NONE (its session was looked at and is on
 * no login, such as an agent on an API key), or unread, which a caller treats as "cannot tell". A look that FAILED is
 * never NONE at once: the last answer is kept for MAX_AGE_MS, then it is unread, and after FAILS_MAX failed looks in a
 * row it is counted on the last account it was read on, or NONE if it was never read, because an agent that can never
 * be read would otherwise have every account asked on every poll, and the usage endpoint refuses for hours when asked
 * too often.
 */
const fs = require('node:fs');
const path = require('node:path');

const NONE = Symbol('no account read');
const UNREAD = Symbol('not read');
const MAX_AGE_MS = 3 * 60 * 60 * 1000;   // six usage polls
const FAILS_MAX = 3;
let readings = new Map();   // sessionName -> { target, at, home, fails, last: the last answer a look gave (undefined: none yet) }
let running = null;

/** The running Claude agents of ours with no Kosmos startup job, from a board roster: [{ name, target }]. A job that
 *  could not be read is not a missing one, so that agent is left to the walk, which says its list is incomplete. */
function outsideOf(roster, { jobMissing = (n) => require('./create').jobMissing(n) } = {}) {
  const out = [];
  for (const c of Array.isArray(roster) ? roster : []) {
    if (!c || !c.sessionName || !c.target || c.isNamedOurs !== true || (c.runner || 'claude') !== 'claude') continue;
    let missing = false;
    try { missing = jobMissing(c.sessionName) === true; } catch { missing = false; }
    if (missing) out.push({ name: c.sessionName, target: c.target });
  }
  return out;
}

/* The folder as an account row names it: none set is the default (null); a link is followed, as a row's folder may not be one. */
function homeOf(ccd) { return typeof ccd === 'string' && ccd ? real(ccd) : null; }
function real(dir) { const r = path.resolve(dir); try { return fs.realpathSync(r); } catch { return r; } }

/** Read each one's account now. One refresh at a time; a second call joins it. Never rejects. */
function refresh(roster, deps = {}) {
  if (running) return running;
  if (!Array.isArray(roster)) return Promise.resolve(0);   // review 4: a roster not read keeps every reading, and every count
  const now = deps.now || Date.now;
  const login = deps.login || ((target) => require('./status').paneAccountRead(target));
  running = (async () => {
    const list = outsideOf(roster, deps);
    const next = new Map();
    for (const { name, target } of list) {
      let got = null;
      try { got = await login(target); } catch { got = null; }
      const before = readings.get(name);
      const same = before && before.target === target ? before : null;
      if (got && got.none === true) next.set(name, { target, at: now(), home: NONE, fails: 0, last: NONE });
      else if (got) { const home = homeOf(got.ccd); next.set(name, { target, at: now(), home, fails: 0, last: home }); }
      else if (same && same.home !== UNREAD && now() - same.at < MAX_AGE_MS) next.set(name, same);   // still fresh
      else {
        /* Failed looks in a row since the last answer (a good look sets 0). After FAILS_MAX of them the agent is counted
           where it was last read (review 3: falling to NONE would stop asking that account, this card's own bug), and on
           NONE only when it was never read at all. Either way it stays there, rather than going unread again every
           MAX_AGE_MS and having every account asked (review 2). */
        const fails = same ? same.fails + 1 : 1;
        const last = same ? same.last : undefined;
        next.set(name, { target, at: now(), home: fails >= FAILS_MAX ? (last === undefined ? NONE : last) : UNREAD, fails, last });
      }
    }
    readings = next;
    return next.size;
  })().catch(() => 0).finally(() => { running = null; });
  return running;
}

/** What is known now for the agents in `roster`: { on(dir, isDefault) -> names, unread -> names not read yet or too old }. */
function known(roster, { now = Date.now, jobMissing } = {}) {
  const unread = [], byHome = new Map();
  for (const { name, target } of outsideOf(roster, jobMissing ? { jobMissing } : {})) {
    const r = readings.get(name);
    if (!r || r.target !== target || r.home === UNREAD || now() - r.at >= MAX_AGE_MS) { unread.push(name); continue; }
    if (r.home === NONE) continue;
    const key = r.home === null ? '' : r.home;
    if (!byHome.has(key)) byHome.set(key, []);
    byHome.get(key).push(name);
  }
  return {
    unread,
    on(dir, isDefault) {
      let key = null;
      try { key = dir ? real(dir) : null; } catch { key = null; }
      return [...(isDefault ? byHome.get('') || [] : []), ...((key && byHome.get(key)) || [])];
    },
  };
}
/** A refresh that always settles, never rejects, and takes at most `ms`: what the timed poll waits on. `allowed` and
 *  `roster` are called inside it, so a throw in either costs this read and never the poll's timer. */
function settled({ allowed, roster, ms = 60000, refresh: go = refresh }) {
  let timer = null;
  const bound = new Promise((resolve) => { timer = setTimeout(resolve, ms); if (timer.unref) timer.unref(); });
  const work = Promise.resolve().then(() => (allowed() === true ? Promise.resolve(roster()).then((r) => go(r)) : null)).catch(() => null);   // kosmos#9486: roster() may be a promise
  return Promise.race([work, bound]).then(() => undefined).finally(() => clearTimeout(timer));
}
/** Whether the read may run: only where the usage poll itself may run live, and with auto-balance on. Each part is a
 *  function so a throw in one reads as "no", never as a crash in the poll's timer. */
function readAllowed({ live, poll, autobalanceOn }) {
  for (const part of [live, poll, autobalanceOn]) {
    let yes = false;
    try { yes = part() === true; } catch { yes = false; }
    if (!yes) return false;
  }
  return true;
}

/** The timed poll's step (review 2): the read, bounded by `settled`, THEN the tick, THEN `next` with whether the tick
 *  started. A throw in the tick or in `next` is caught here, so the step always settles and never rejects. */
function pollAfter({ allowed, roster, tick, next = null, ms, refresh: go }) {
  return settled({ allowed, roster, ms, refresh: go }).then(() => {
    let started = false;
    try { started = tick() === true; } catch { started = false; }
    if (typeof next === 'function') { try { next(started); } catch { /* best-effort: the poll's own timer is gone */ } }
    return started;
  });
}
function resetForTests() { readings = new Map(); running = null; }

module.exports = { outsideOf, refresh, known, settled, readAllowed, pollAfter, NONE, MAX_AGE_MS, FAILS_MAX, resetForTests };
