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
 * Three answers for an agent: an account folder (null: the default account), NONE (its session was read and does not
 * name one it can be sure of, such as an agent on an API key), or not read yet, which a caller treats as "cannot tell".
 */
const path = require('node:path');

const NONE = Symbol('no account read');
const MAX_AGE_MS = 3 * 60 * 60 * 1000;   // six usage polls: a reading that stopped being renewed is "cannot tell" again
let readings = new Map();   // sessionName -> { target, at, home }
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

/** Read each one's account now. One refresh at a time; a second call joins it. Never rejects. */
function refresh(roster, deps = {}) {
  if (running) return running;
  const now = deps.now || Date.now;
  const login = deps.login || ((target) => require('./status').paneLoginRead(target));
  running = (async () => {
    const list = outsideOf(roster, deps);
    const next = new Map();
    for (const { name, target } of list) {
      let got = null;
      try { got = await login(target); } catch { got = null; }
      const before = readings.get(name);
      if (got) next.set(name, { target, at: now(), home: typeof got.ccd === 'string' && got.ccd ? path.resolve(got.ccd) : null });
      // One failed read keeps the last answer for the same pane, until it is too old; with none, it is NONE.
      else if (before && before.target === target && now() - before.at < MAX_AGE_MS) next.set(name, before);
      else next.set(name, { target, at: now(), home: NONE });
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
    if (!r || r.target !== target || now() - r.at >= MAX_AGE_MS) { unread.push(name); continue; }
    if (r.home === NONE) continue;
    const key = r.home === null ? '' : r.home;
    if (!byHome.has(key)) byHome.set(key, []);
    byHome.get(key).push(name);
  }
  return {
    unread,
    on(dir, isDefault) {
      let key = null;
      try { key = dir ? path.resolve(dir) : null; } catch { key = null; }
      return [...(isDefault ? byHome.get('') || [] : []), ...((key && byHome.get(key)) || [])];
    },
  };
}
function resetForTests() { readings = new Map(); running = null; }

module.exports = { outsideOf, refresh, known, NONE, MAX_AGE_MS, resetForTests };
