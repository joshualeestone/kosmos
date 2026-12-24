'use strict';
/**
 * kosmos#11825 item 1: what a person checks after a restart, in one read (`kosmos after-restart`, GET
 * /api/board/after-restart). Windows fleet feedback: after a restart the person checked five things by hand. This
 * gathers the four a board can answer by itself; the fifth, whether every agent answers, costs each agent a turn, so
 * the CLIs run `kosmos agent check` only when asked (--check).
 *
 *   version        the version this board runs (the route answering is the "board answers" check)
 *   tasks          Windows only: the board's sign-in task and its watchdog. On a Mac or Linux there are none.
 *   agents         each agent and whether it starts on its own (engine/register.js survey: true, false, or null for
 *                  "could not look"), on every system
 *   store          this start's check of Kosmos's own files (engine/storecheck.js report(), as `kosmos start-check`)
 *   lastDelivered  the newest message Kosmos typed into an agent and saw land (`placed`, or a kept message typed
 *                  later), without its text
 *
 * Read-only: nothing here registers, starts or changes anything. Every part fails on its own: a part that could not be
 * read says so (known: false, or null) and the others are still answered. Never throws.
 */

/* The newest delivery in the message log. A held message (kept on a usage limit) is typed later, and its own
   `held-delivered` row carries that later time, so the row's own `at` is what orders it. `unconfirmed` may or may not
   have landed, so it is not called delivered. */
function lastDelivered(rows) {
  let best = null;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== 'object' || r.state !== 'placed' || typeof r.at !== 'string') continue;
    if (r.kind !== 'message' && r.kind !== 'held-delivered') continue;
    const t = Date.parse(r.at);
    if (!Number.isFinite(t)) continue;
    if (!best || t >= best.t) best = { t, row: r };
  }
  if (!best) return null;
  const r = best.row;
  const id = r.kind === 'held-delivered' ? r.of : r.id;   // a kept message's row points back at the message it typed
  return {
    id: typeof id === 'string' ? id : null,
    from: typeof r.from === 'string' ? r.from : null,
    to: typeof r.to === 'string' ? r.to : null,
    at: r.at,
    kept: r.kind === 'held-delivered',
  };
}

function tasks(platform, d) {
  if (platform !== 'win32') return { windows: false };
  let board;
  try { board = d.win32board().status(); } catch { board = { known: false, because: 'we could not look' }; }
  let watchdog;
  try { watchdog = d.win32board().watchdogPresence(); } catch { watchdog = { known: false, because: 'we could not look' }; }
  return { windows: true, board, watchdog };
}

function agents(d) {
  let s;
  try { s = d.register().survey(); } catch { return { known: false, list: [] }; }
  if (!s || s.ok === false || !Array.isArray(s.agents)) return { known: false, list: [] };
  const list = s.agents
    .filter((a) => a && a.profile === true && a.removed !== true && typeof a.name === 'string')
    .map((a) => ({ name: a.name, shownAs: typeof a.shownAs === 'string' ? a.shownAs : a.name, job: a.job === true ? true : a.job === false ? false : null }));
  return { known: true, list };
}

function store(d) {
  try { return d.storecheck().report(); } catch { return { ran: false, checked: false, files: [] }; }
}

function delivered(d) {
  try { return { known: true, last: lastDelivered(d.messages().readLog()) }; } catch { return { known: false, last: null }; }
}

/* deps: modules are injected for the tests; the board passes none and gets the real ones. */
function gather(opts) {
  const o = opts || {};
  const d = {
    win32board: o.win32board ? () => o.win32board : () => require('./win32board'),
    register: o.register ? () => o.register : () => require('./register'),
    storecheck: o.storecheck ? () => o.storecheck : () => require('./storecheck'),
    messages: o.messages ? () => o.messages : () => require('./messages'),
  };
  const platform = o.platform || process.platform;
  return {
    version: typeof o.version === 'string' ? o.version : null,
    tasks: tasks(platform, d),
    agents: agents(d),
    store: store(d),
    delivered: delivered(d),
  };
}

module.exports = { gather, lastDelivered };
