'use strict';
/* kosmos#11627 slice 2: Allow once. When the hold (engine/kosmos-irreversible-hold.js) refuses a command, the person can
 * allow that one command, for that one agent, once: the board page writes a grant here, and the hook uses it up the next
 * time that agent runs exactly that command.
 *
 * A grant is { agent, command, until }. The command is compared after joining backslash-newline continuations and
 * collapsing runs of spaces, so a re-typed line with different spacing still matches; any other difference does not.
 * It lasts TTL_MS. Atomic save; a failure to read or save never throws.
 *
 * What it guards against, so it is not read as more: an agent acting on a wrong belief. Any process on this computer
 * can write this file, so it is not a lock against an agent setting out to get round the hold.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const FILE = path.join(store.ROOT, 'irreversible-allow.json');
const TTL_MS = 10 * 60 * 1000;
const MAX_GRANTS = 50;          // a bound on the file; the oldest grants beyond it are dropped
const MAX_COMMAND = 8000;

/** The form two commands are compared in. */
function sameForm(command) {
  return String(command).replace(/\\\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

function readGrants(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    const list = v && Array.isArray(v.grants) ? v.grants : [];
    return list.filter((g) => g && typeof g.agent === 'string' && typeof g.command === 'string' && Number.isFinite(g.until));
  } catch {
    return [];
  }
}

function save(file, grants) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  store.saveFlushed(file, JSON.stringify({ grants }) + '\n');
}

/** Allow `command` once for `agent`, until now + TTL_MS. @returns {{ok:boolean, because?:string, until?:number}} */
function grant(agent, command, opts = {}) {
  const file = opts.file || FILE;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || !agent.trim() || agent.length > 200) return { ok: false, because: 'name the agent' };
  if (typeof command !== 'string' || !sameForm(command) || command.length > MAX_COMMAND) return { ok: false, because: 'name the command' };
  const until = now + TTL_MS;
  try {
    const kept = readGrants(file).filter((g) => g.until > now);
    kept.push({ agent, command: sameForm(command), until });
    save(file, kept.slice(-MAX_GRANTS));
    return { ok: true, until };
  } catch {
    return { ok: false, because: 'we could not save that' };
  }
}

/** Use up a grant for exactly this agent and command, if one is still good. @returns {boolean} */
function take(agent, command, opts = {}) {
  const file = opts.file || FILE;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || !agent || typeof command !== 'string') return false;
  const want = sameForm(command);
  try {
    const all = readGrants(file);
    const live = all.filter((g) => g.until > now);
    const i = live.findIndex((g) => g.agent === agent && g.command === want);
    if (i < 0) {
      if (live.length !== all.length) save(file, live);
      return false;
    }
    live.splice(i, 1);
    save(file, live);
    return true;
  } catch {
    return false;
  }
}

module.exports = { grant, take, sameForm, FILE, TTL_MS };
