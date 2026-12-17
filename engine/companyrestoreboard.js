'use strict';
/**
 * kosmos#11288 slice 6: the board's side of a company's restore. Keeps what Kosmos+ last said about this computer's code
 * (engine/companyrestore.js look) and hands the list and the run to the one restore slot (engine/personalrestorejob.js).
 *
 *   startHere()      asks now and every hour. An admin can release only to a computer Kosmos+ has heard from, and an
 *                    hourly ask is how it stays heard from while the wait runs. Nothing is sent while no code is kept.
 *   refresh()        asks now: after a code is made, and when Settings shows the panel (at most once a minute there)
 *   status(opts)     { state, restore?: { id, email }, because?, over?, running, startedAt, last }, for the screen
 *   list(id), start(id, key), stop()
 *
 * Off unless KOSMOS_ORG_RESTORE=1, as the code itself is.
 */
const companyrestore = require('./companyrestore');

const EVERY_MS = 60 * 60 * 1000;
const SCREEN_MS = 60 * 1000;
const NOTHING = { state: 'none' };
let seen = NOTHING;      // look()'s last answer
let askedAt = 0;
let asking = null;
let over = false;        // the last code went because Kosmos+ said its restore was over, and no new one was made since
let timer = null;

const on = () => String(process.env.KOSMOS_ORG_RESTORE || '').trim() === '1';
const job = () => require('./personalrestorejob').forKind('company');

/* One ask at a time; a second caller gets the same answer. */
function refresh(deps = {}) {
  if (!on()) return Promise.resolve(NOTHING);
  if (asking) return asking;
  askedAt = Date.now();
  const p = Promise.resolve()
    .then(() => (deps.look || companyrestore.look)({ ...deps, busy: job().status().running }))
    .catch(() => ({ state: 'unreachable', because: 'Kosmos+ could not be reached.' }))
    .then((got) => {
      if (got.state === 'finished') { over = true; seen = NOTHING; } else { if (got.state !== 'none') over = false; seen = got; }
      return seen;
    })
    .finally(() => { asking = null; });
  asking = p;
  return p;
}

/* The code was made or removed here, so nothing known of the last one stands. */
function codeChanged() { seen = NOTHING; over = false; askedAt = 0; }

async function status(opts = {}) {
  if (!on()) return { state: 'none', running: false, startedAt: null, last: null };
  if (opts.fresh && Date.now() - askedAt >= SCREEN_MS) await refresh(opts.deps);
  const { state, because, restore } = seen;
  return { state, ...(restore ? { restore: { id: restore.id, email: restore.email } } : {}), ...(because ? { because } : {}), ...(over ? { over: true } : {}),
    ...job().status({ namesHidden: opts.namesHidden }) };
}

const shown = (id) => seen.state === 'released' && typeof id === 'string' && seen.restore.id === id;
const NOT_SHOWN = { ok: false, code: 'another_restore', because: 'That restore is not here any more. Open Settings again to see what is.' };
function list(id, deps) { return shown(id) ? job().list(id, deps) : Promise.resolve(NOT_SHOWN); }
function start(id, key, deps) { return shown(id) ? job().start(key, id, deps) : NOT_SHOWN; }
function stop() { return job().stop(); }
const running = () => job().status().running;

function startHere() {
  if (!on() || timer) return;
  refresh();
  timer = setInterval(() => { refresh(); }, EVERY_MS);
  if (timer.unref) timer.unref();
}

function resetForTests() { seen = NOTHING; askedAt = 0; asking = null; over = false; if (timer) clearInterval(timer); timer = null; }

module.exports = { startHere, refresh, codeChanged, status, list, start, stop, running, _resetForTests: resetForTests };
