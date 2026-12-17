'use strict';
/**
 * kosmos#11288 slice 6: the board's side of a company's restore. Keeps what Kosmos+ last said about this computer's code
 * (engine/companyrestore.js look) and hands the list and the run to the one restore slot (engine/personalrestorejob.js).
 *
 *   startHere()      asks now and every hour. An admin can release only to a computer Kosmos+ has heard from, and an
 *                    hourly ask is how it stays heard from while the wait runs. Nothing is sent while no code is kept.
 *   refresh()        asks now: after a code is made, and when Settings shows the panel (at most once a minute there)
 *   status(opts)     { state, restore?: { id, email }, because?, confirmed?, over?, running, startedAt, last }, for the
 *                    screen. confirmed: Kosmos+ has bound this code before, said beside `unreachable` only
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
let code = 0;            // raised when the code changes: an answer about an earlier one is dropped
let confirmed = false;   // Kosmos+ has answered for this code
let ran = false;         // a run was started and its end has not been looked at
let over = false;        // the last code went because Kosmos+ said its restore was over, and no new one was made since
let timer = null;

const on = () => String(process.env.KOSMOS_ORG_RESTORE || '').trim() === '1';
const job = () => require('./personalrestorejob').forKind('company');

/* One ask at a time; a second caller gets the same answer, unless it was asked about a code that is no longer here. */
function refresh(deps = {}) {
  if (!on()) return Promise.resolve(NOTHING);
  if (asking && asking.code === code) return asking.answer;
  const mine = { code, answer: null };
  askedAt = Date.now();
  const p = Promise.resolve()
    .then(() => (deps.look || companyrestore.look)({ ...deps, busy: job().status().running }))
    .catch(() => ({ state: 'unreachable', because: 'Kosmos+ could not be reached.' }))
    .then((got) => {
      if (mine.code !== code) return seen;
      if (got.state === 'finished') { over = true; confirmed = false; seen = NOTHING; return seen; }
      // Kosmos+ did not answer: what it said last still stands, and a run asks again itself before it reads anything.
      if (got.state === 'unreachable' && !got.code && (seen.state === 'waiting' || seen.state === 'released')) return seen;
      if (got.state !== 'none') over = false;
      if (got.state === 'waiting' || got.state === 'released') confirmed = true;
      seen = got;
      return seen;
    })
    .finally(() => { if (asking === mine) asking = null; });
  mine.answer = p;
  asking = mine;
  return p;
}

/* A run that arrived whole has removed its code, so its release is not offered again. Any other end: ask afresh. */
function settle() {
  const { running, last } = job().status();
  if (running || !ran) return;
  ran = false;
  if (last && last.finished === true) { seen = NOTHING; confirmed = false; code += 1; } else askedAt = 0;
}

/* The code was made or removed here, so nothing known of the last one stands, nor what its restore ended with.
   Never while one runs (the route refuses both then). */
function codeChanged() { seen = NOTHING; over = false; confirmed = false; ran = false; askedAt = 0; code += 1; job().drop(); }

async function status(opts = {}) {
  if (!on()) return { state: 'none', running: false, startedAt: null, last: null };
  settle();
  if (opts.fresh && Date.now() - askedAt >= SCREEN_MS) await refresh(opts.deps);
  const { state, because, restore } = seen;
  return { state, ...(restore ? { restore: { id: restore.id, email: restore.email } } : {}), ...(because ? { because } : {}),
    ...(state === 'unreachable' && confirmed ? { confirmed: true } : {}), ...(over ? { over: true } : {}),
    ...job().status({ namesHidden: opts.namesHidden }) };
}

const shown = (id) => { settle(); return seen.state === 'released' && typeof id === 'string' && seen.restore.id === id; };
const NOT_SHOWN = { ok: false, code: 'another_restore', because: 'That restore is not here any more. Open Settings again to see what is.' };
function list(id, deps) { return shown(id) ? job().list(id, deps) : Promise.resolve(NOT_SHOWN); }
function start(id, key, deps) {
  if (!shown(id)) return NOT_SHOWN;
  const r = job().start(key, id, deps);
  if (r.ok) ran = true;
  return r;
}
function stop() { return job().stop(); }
const running = () => job().status().running;

function startHere() {
  if (!on() || timer) return;
  refresh();
  timer = setInterval(() => { refresh(); }, EVERY_MS);
  if (timer.unref) timer.unref();
}

function resetForTests() { seen = NOTHING; askedAt = 0; asking = null; over = false; confirmed = false; ran = false; code += 1; if (timer) clearInterval(timer); timer = null; }

module.exports = { startHere, refresh, codeChanged, status, list, start, stop, running, _resetForTests: resetForTests };
