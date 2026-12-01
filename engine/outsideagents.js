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
 * never NONE at once: the last answer is kept for MAX_AGE_MS, then it is unread, and only after FAILS_MAX failed looks in
 * a row with no answer is it NONE, because an agent that can never be read would otherwise have every account asked on
 * every poll, and the usage endpoint refuses for hours when asked too often.
 */
const fs = require('node:fs');
const path = require('node:path');

const NONE = Symbol('no account read');
const UNREAD = Symbol('not read');
const MAX_AGE_MS = 3 * 60 * 60 * 1000;   // six usage polls
const FAILS_MAX = 3;
let readings = new Map();   // sessionName -> { target, at, home, fails }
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
      if (got && got.none === true) next.set(name, { target, at: now(), home: NONE, fails: 0 });
      else if (got) next.set(name, { target, at: now(), home: homeOf(got.ccd), fails: 0 });
      else {
        const fails = same && same.home === UNREAD ? same.fails + 1 : 1;   // failed looks in a row with no answer
        if (same && same.home !== UNREAD && now() - same.at < MAX_AGE_MS) next.set(name, same);
        else next.set(name, { target, at: now(), home: fails >= FAILS_MAX ? NONE : UNREAD, fails });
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
  const work = Promise.resolve().then(() => (allowed() === true ? go(roster()) : null)).catch(() => null);
  return Promise.race([work, bound]).then(() => undefined).finally(() => clearTimeout(timer));
}
function resetForTests() { readings = new Map(); running = null; }

module.exports = { outsideOf, refresh, known, settled, NONE, MAX_AGE_MS, FAILS_MAX, resetForTests };
