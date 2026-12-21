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
/* The last command held for each agent, so the board can show it beside the agent's question with Allow once. */
const HELD_FILE = path.join(store.ROOT, 'irreversible-held.json');
const TTL_MS = 10 * 60 * 1000;
const HELD_TTL_MS = 30 * 60 * 1000;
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

function readHeld(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v && v.held && typeof v.held === 'object' && !Array.isArray(v.held) ? v.held : {};
  } catch {
    return {};
  }
}

/** Remember that `command` was just held for `agent` (the hook calls this). Never throws. */
function noteHeld(agent, command, opts = {}) {
  const file = opts.heldFile || HELD_FILE;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || !agent || typeof command !== 'string' || !sameForm(command)) return;
  try {
    const held = readHeld(file);
    for (const k of Object.keys(held)) if (!(held[k] && held[k].at > now - HELD_TTL_MS)) delete held[k];
    held[agent] = { command: sameForm(command).slice(0, MAX_COMMAND), at: now };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    store.saveFlushed(file, JSON.stringify({ held }) + '\n');
  } catch { /* the board just shows no Allow once */ }
}

/** The command last held for `agent` in the past HELD_TTL_MS, or null. */
function heldFor(agent, opts = {}) {
  const file = opts.heldFile || HELD_FILE;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || !agent) return null;
  const h = Object.prototype.hasOwnProperty.call(readHeld(file), agent) ? readHeld(file)[agent] : null;
  return h && typeof h.command === 'string' && Number.isFinite(h.at) && h.at > now - HELD_TTL_MS ? { command: h.command, at: h.at } : null;
}

module.exports = { grant, take, noteHeld, heldFor, sameForm, FILE, HELD_FILE, TTL_MS, HELD_TTL_MS };
