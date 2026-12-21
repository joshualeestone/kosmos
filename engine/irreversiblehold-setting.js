'use strict';
/* kosmos#11627 slice 1: the switch for holding publishing, sending and paying commands for the person's yes
 * (engine/kosmos-irreversible-hold.js is the hook; engine/agentpermission.js puts it in the agents' settings file when
 * this reads on). Atomic save; a write failure returns a reason and never throws.
 *
 * OFF when never configured (a missing file). A file that exists but cannot be read or parsed reads ON: this is a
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

module.exports = { read, write, FILE };
