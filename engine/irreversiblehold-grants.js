'use strict';
/* kosmos#11627 slice 2: Allow once. When the hold (engine/kosmos-irreversible-hold.js) refuses a command, the person can
 * allow that one command, for that one agent, once: the board page writes a grant here, and the hook uses it up the next
 * time that agent runs exactly that command.
 *
 * One file per grant, named by a hash of the agent and the command, holding when it runs out. Using a grant renames its
 * file to a name of its own before reading it, so two hooks racing for one grant cannot both get it, and a grant written
 * while a hook reads is never lost (no list is read and written back). A grant lasts TTL_MS.
 *
 * Commands are compared as typed, after making line endings \n and trimming the ends.
 *
 * The last command held for each agent is kept in a file of its own (HELD_DIR), so the board can show it with Allow once
 * while the agent asks.
 *
 * What it guards against, so it is not read as more: an agent acting on a wrong belief. Any process on this computer
 * can write these files, so it is not a lock against an agent setting out to get round the hold.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const store = require('./store');

const DIR = path.join(store.ROOT, 'irreversible-allow');
const HELD_DIR = path.join(store.ROOT, 'irreversible-held');
const TTL_MS = 10 * 60 * 1000;
const HELD_TTL_MS = 30 * 60 * 1000;
const MAX_COMMAND = 8000;

/** The form two commands are compared (and shown) in: the text as typed, line endings made \n and the ends trimmed.
    Nothing inside it is joined or collapsed (inside quotes a space or a backslash-newline is part of the command). */
function sameForm(command) {
  return String(command).replace(/\r\n/g, '\n').trim();
}

/* The hook knows its agent by its token's name, the board by the session name; both reduce to the same store key
   (the hook refuses when two names share one), so grants and held commands are filed under that key. */
function keyOf(agent) {
  try { return store.safeKey(agent); } catch { return null; }
}

function grantFile(dir, agent, command) {
  return path.join(dir, crypto.createHash('sha256').update(keyOf(agent) + '\0' + sameForm(command)).digest('hex') + '.json');
}

/** Allow `command` once for `agent`, until now + TTL_MS. @returns {{ok:boolean, because?:string, until?:number}} */
function grant(agent, command, opts = {}) {
  const dir = opts.dir || DIR;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || agent.length > 200 || !keyOf(agent)) return { ok: false, because: 'name the agent' };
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
    let v = null;
    try { v = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { v = null; }   // unreadable counts as run out
    if (!(v && v.until > now)) { try { fs.unlinkSync(p); } catch { /* gone */ } }
  }
}

/** Take back a grant for this agent and command (Don't allow after Allow once). Never throws. */
function revoke(agent, command, opts = {}) {
  const dir = opts.dir || DIR;
  if (typeof agent !== 'string' || !keyOf(agent) || typeof command !== 'string' || !sameForm(command)) return;
  try { fs.unlinkSync(grantFile(dir, agent, command)); } catch { /* none */ }
}

/** Use up a grant for exactly this agent and command, if one is still good. @returns {boolean} */
function take(agent, command, opts = {}) {
  const dir = opts.dir || DIR;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || !keyOf(agent) || typeof command !== 'string' || !sameForm(command)) return false;
  const p = grantFile(dir, agent, command);
  const mine = p + '.taken-' + process.pid + '-' + crypto.randomBytes(6).toString('hex');
  try { fs.renameSync(p, mine); } catch { return false; }   // no grant, or another hook took it first
  let good = false;
  try { const v = JSON.parse(fs.readFileSync(mine, 'utf8')); good = Boolean(v && v.until > now); } catch { good = false; }
  try { fs.unlinkSync(mine); } catch { /* prune removes it later */ }
  return good;
}

/* One file per hold, named <key>-<time>-<random>.json, so a delete only ever removes the file it read: a hook writing
   a newer hold at the same moment is never lost to it. The newest file for a key is the held command. */
function heldFiles(dir, agent) {
  const key = keyOf(agent);
  if (!key) return [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const pre = key + '-';
  return names.filter((n) => n.startsWith(pre) && /^\d+-[0-9a-f]{12}\.json$/.test(n.slice(pre.length)))
    .map((n) => ({ file: path.join(dir, n), at: Number(n.slice(pre.length).split('-')[0]) }))
    .sort((x, y) => y.at - x.at);
}
function readHeldFile(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v && typeof v.command === 'string' && Number.isFinite(v.at) ? v : null;
  } catch {
    return null;
  }
}
const drop = (file) => { try { fs.unlinkSync(file); } catch { /* already gone */ } };

/** Remember that `command` was just held for `agent` (the hook calls this). Never throws. */
function noteHeld(agent, command, opts = {}) {
  const dir = opts.heldDir || HELD_DIR;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || !keyOf(agent) || typeof command !== 'string' || !sameForm(command) || command.length > MAX_COMMAND) return;
  try {
    const older = heldFiles(dir, agent);
    /* The same command held again (an agent retrying before the person answers) keeps its first time and records the
       latest, so a question asked after either one gets the box. */
    const same = older[0] && readHeldFile(older[0].file);
    const first = same && same.command === sameForm(command) && same.at > now - HELD_TTL_MS ? same.at : now;
    fs.mkdirSync(dir, { recursive: true });
    const name = keyOf(agent) + '-' + Math.max(0, Math.floor(now)) + '-' + crypto.randomBytes(6).toString('hex') + '.json';
    store.saveFlushed(path.join(dir, name), JSON.stringify({ command: sameForm(command), at: first, last: now }) + '\n');
    older.forEach((o) => drop(o.file));   // only the files read before this one was written
  } catch { /* the board just shows no Allow once */ }
}

/** Forget the held command for `agent` once the person has answered it (only if it is still that command). Never throws. */
function clearHeld(agent, command, opts = {}) {
  const dir = opts.heldDir || HELD_DIR;
  if (typeof agent !== 'string' || !keyOf(agent) || typeof command !== 'string') return;
  const newest = heldFiles(dir, agent)[0];
  const h = newest && readHeldFile(newest.file);
  if (h && h.command === sameForm(command)) drop(newest.file);
}

/** The command last held for `agent` in the past HELD_TTL_MS, or null. A held command past its time is removed from
    disk (it can carry a credential); only the file read is removed. */
function heldFor(agent, opts = {}) {
  const dir = opts.heldDir || HELD_DIR;
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  if (typeof agent !== 'string' || !keyOf(agent)) return null;
  const files = heldFiles(dir, agent);
  for (const o of files.slice(1)) drop(o.file);   // older holds a crashed write left behind
  const h = files[0] && readHeldFile(files[0].file);
  if (h && h.at > now - HELD_TTL_MS) return { command: h.command, at: h.at, last: Number.isFinite(h.last) ? h.last : h.at };
  if (files[0]) drop(files[0].file);
  return null;
}

const BESIDE_BEFORE_MS = 10 * 60 * 1000;
const BESIDE_AFTER_MS = 60 * 1000;
/** The held command for `agent` only when `askedAt` (when the question it is asking began) is at most
    BESIDE_BEFORE_MS after the latest hold of it, and not before the first (a minute's skew allowed); no `askedAt`,
    no command. */
function heldBeside(agent, askedAt, opts = {}) {
  const asked = typeof askedAt === 'string' ? Date.parse(askedAt) : NaN;
  if (!Number.isFinite(asked)) return null;
  const h = heldFor(agent, opts);
  return h && asked >= h.at - BESIDE_AFTER_MS && asked <= h.last + BESIDE_BEFORE_MS ? { command: h.command, at: h.at } : null;
}

module.exports = { grant, take, revoke, noteHeld, heldFor, heldBeside, clearHeld, sameForm, DIR, HELD_DIR, TTL_MS, HELD_TTL_MS };
