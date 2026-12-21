'use strict';
/* kosmos#11627 slice 2: Allow once. When the hold (engine/kosmos-irreversible-hold.js) refuses a command, the person can
 * allow that one command, for that one agent, once: the board page writes a grant here, and the hook uses it up the next
 * time that agent runs exactly that command.
 *
 * One file per grant, named by a hash of the agent and the command, holding when it runs out. Using a grant renames its
 * file to a name of its own before reading it, so two hooks racing for one grant cannot both get it, and a grant written
 * while a hook reads is never lost (no list is read and written back). A grant lasts TTL_MS.
 *
 * Commands are compared after joining backslash-newline continuations and collapsing runs of spaces and tabs inside each
 * line; a bare newline still separates two commands, so "a\nb" and "a b" differ.
 *
 * The last command held for each agent is kept beside it (HELD_FILE), so the board can show it with Allow once while the
 * agent asks. That file is a convenience for the screen; losing an update to it only hides or keeps the box.
 *
 * What it guards against, so it is not read as more: an agent acting on a wrong belief. Any process on this computer
 * can write these files, so it is not a lock against an agent setting out to get round the hold.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store');

const DIR = path.join(store.ROOT, 'irreversible-allow');
const HELD_FILE = path.join(store.ROOT, 'irreversible-held.json');
const TTL_MS = 10 * 60 * 1000;
const HELD_TTL_MS = 30 * 60 * 1000;
const MAX_COMMAND = 8000;

/** The form two commands are compared (and shown) in. */
function sameForm(command) {
  return String(command).replace(/\\\r?\n/g, ' ').split(/\r?\n/)
    .map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n');
}

function grantFile(dir, agent, command) {
  return path.join(dir, crypto.createHash('sha256').update(agent + '\0' + sameForm(command)).digest('hex') + '.json');
}

/** Allow `command` once for `agent`, until now + TTL_MS. @returns {{ok:boolean, because?:string, until?:number}} */
function grant(agent, command, opts = {}) {
  const dir = opts.dir || DIR;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || !agent.trim() || agent.length > 200) return { ok: false, because: 'name the agent' };
  if (typeof command !== 'string' || !sameForm(command) || command.length > MAX_COMMAND) return { ok: false, because: 'name the command' };
  const until = now + TTL_MS;
  try {
    fs.mkdirSync(dir, { recursive: true });
    prune(dir, now);
    store.saveFlushed(grantFile(dir, agent, command), JSON.stringify({ until }) + '\n');
  } catch {
    return { ok: false, because: 'we could not save that' };
  }
  clearHeld(agent, command, opts);
  return { ok: true, until };
}

/* Spent and run-out grant files go; a failure to remove one is harmless (it has run out). */
function prune(dir, now) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) {
    const p = path.join(dir, n);
    if (/\.taken-/.test(n)) { try { if (fs.statSync(p).mtimeMs < now - TTL_MS) fs.unlinkSync(p); } catch { /* gone */ } continue; }
    if (!/^[0-9a-f]{64}\.json$/.test(n)) continue;
    try { const v = JSON.parse(fs.readFileSync(p, 'utf8')); if (!(v && v.until > now)) fs.unlinkSync(p); } catch { /* left */ }
  }
}

/** Use up a grant for exactly this agent and command, if one is still good. @returns {boolean} */
function take(agent, command, opts = {}) {
  const dir = opts.dir || DIR;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || !agent || typeof command !== 'string' || !sameForm(command)) return false;
  const p = grantFile(dir, agent, command);
  const mine = p + '.taken-' + process.pid + '-' + crypto.randomBytes(6).toString('hex');
  try { fs.renameSync(p, mine); } catch { return false; }   // no grant, or another hook took it first
  let good = false;
  try { const v = JSON.parse(fs.readFileSync(mine, 'utf8')); good = Boolean(v && v.until > now); } catch { good = false; }
  try { fs.unlinkSync(mine); } catch { /* prune removes it later */ }
  return good;
}

function readHeld(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v && v.held && typeof v.held === 'object' && !Array.isArray(v.held) ? v.held : {};
  } catch {
    return {};
  }
}
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** Remember that `command` was just held for `agent` (the hook calls this). Never throws. */
function noteHeld(agent, command, opts = {}) {
  const file = opts.heldFile || HELD_FILE;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || !agent || typeof command !== 'string' || !sameForm(command) || command.length > MAX_COMMAND) return;
  try {
    const held = readHeld(file);
    for (const k of Object.keys(held)) if (!(held[k] && held[k].at > now - HELD_TTL_MS)) delete held[k];
    held[agent] = { command: sameForm(command), at: now };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    store.saveFlushed(file, JSON.stringify({ held }) + '\n');
  } catch { /* the board just shows no Allow once */ }
}

/** Forget the held command for `agent` once the person has answered it (only if it is still that command). Never throws. */
function clearHeld(agent, command, opts = {}) {
  const file = opts.heldFile || HELD_FILE;
  if (typeof agent !== 'string' || !agent || typeof command !== 'string') return;
  try {
    const held = readHeld(file);
    if (!own(held, agent) || !held[agent] || held[agent].command !== sameForm(command)) return;
    delete held[agent];
    store.saveFlushed(file, JSON.stringify({ held }) + '\n');
  } catch { /* the box goes when the agent stops asking anyway */ }
}

/** The command last held for `agent` in the past HELD_TTL_MS, or null. */
function heldFor(agent, opts = {}) {
  const file = opts.heldFile || HELD_FILE;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || !agent) return null;
  const held = readHeld(file);
  const h = own(held, agent) ? held[agent] : null;
  return h && typeof h.command === 'string' && Number.isFinite(h.at) && h.at > now - HELD_TTL_MS ? { command: h.command, at: h.at } : null;
}

module.exports = { grant, take, noteHeld, heldFor, clearHeld, sameForm, DIR, HELD_FILE, TTL_MS, HELD_TTL_MS };
