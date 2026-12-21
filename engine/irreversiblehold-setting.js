'use strict';
/* kosmos#11627 slice 1: the switch for holding publishing, sending and paying commands for the person's yes
 * (engine/kosmos-irreversible-hold.js is the hook; engine/agentpermission.js puts it in the agents' settings file when
 * this reads on). Atomic save; a write failure returns a reason and never throws.
 *
 * A missing file reads OFF. settleDefault (below) writes the file at the board's first start (on for a new install), so
 * a missing file is only seen before that, or after a first write failed.
 * A file that exists but cannot be read or parsed reads ON: this is a
 * safety hold, so a switch nobody can read keeps holding rather than silently lifting.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const FILE = path.join(store.ROOT, 'irreversible-hold.json');

/** @returns {{on:boolean,ok:boolean}} */
function read(file = FILE) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return { on: false, ok: true };
    return { on: true, ok: false };
  }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return { on: true, ok: false }; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || typeof parsed.on !== 'boolean') return { on: true, ok: false };
  return { on: parsed.on, ok: true };
}

function write(patch, file = FILE) {
  if (!patch || typeof patch.on !== 'boolean') return { ok: false, because: 'say on or off' };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    store.saveFlushed(file, JSON.stringify({ on: patch.on }) + '\n');
    return { ok: true };
  } catch {
    return { ok: false, because: 'we could not save that setting' };
  }
}

/* kosmos#11627 slice 3 (Splinter's call, 2026-12-21, on the card): ON for a new install, OFF for every install that
   already existed, and OFF on a throwaway board. Settled once, at the board's start, and written, so later starts read
   the file and never decide again. Files any earlier run leaves in the data root mark an install that already existed;
   none of them present marks a new one. A throwaway board says so with AGENT_WORKFORCE_DRY_RUN=1 or
   KOSMOS_IRREVERSIBLE_HOLD_DEFAULT=off. Returns what it did; never throws. */
const EARLIER_RUN = ['ping.json', 'seen-version.json', 'agent-permission-settings.json', 'first-run.json',
  'board-alive.json', 'board-restart-history.json'];
function settleDefault(opts = {}) {
  /* FILE is fixed when this module loads: one data root per board process (each world starts its own). */
  const file = opts.file || FILE;
  const root = opts.root || path.dirname(file);
  const env = opts.env || process.env;
  try {
    if (fs.existsSync(file)) return { settled: false, because: 'already set' };
    const throwaway = env.AGENT_WORKFORCE_DRY_RUN === '1' || String(env.KOSMOS_IRREVERSIBLE_HOLD_DEFAULT || '').toLowerCase() === 'off';
    const earlier = EARLIER_RUN.some((n) => fs.existsSync(path.join(root, n)));
    const on = !throwaway && !earlier;
    const saved = write({ on }, file);
    return { settled: saved.ok, on, because: throwaway ? 'throwaway board' : earlier ? 'an install that already existed' : 'a new install' };
  } catch {
    return { settled: false, because: 'could not look' };
  }
}

/* Writes a decision settleDefault could not save, once a minute up to `tries` times, while the file is still missing
   (a choice the person made in between is never overwritten). Timers do not hold the process open. */
function retryDefault(on, opts = {}) {
  const file = opts.file || FILE;
  let left = Number.isInteger(opts.tries) ? opts.tries : 10;
  const every = Number.isFinite(opts.everyMs) ? opts.everyMs : 60 * 1000;
  const tick = () => {
    left -= 1;
    let done = false;
    try { done = fs.existsSync(file) || write({ on }, file).ok; } catch { done = false; }
    if (done) { if (opts.onDone) opts.onDone(); return; }
    if (left > 0) setTimeout(tick, every).unref();
    else {
      console.warn('kosmos#11627: the hold\'s default still could not be saved; it reads off until set in Settings');
      if (opts.onGiveUp) opts.onGiveUp();
    }
  };
  setTimeout(tick, every).unref();
}

module.exports = { read, write, settleDefault, retryDefault, EARLIER_RUN, FILE };
