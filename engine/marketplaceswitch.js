'use strict';

/**
 * The marketplace switch (kosmos#10403, slice B): with it on, New Agent's "Create a Team of Agents" opens the
 * marketplace; with it off, that tile goes to the Team step as before. Set by `kosmos marketplace on|off` and by
 * Settings > Advanced, read each time New Agent opens (GET /api/marketplace-setting), so a change needs no restart.
 *
 * Its own file under the one data root, modelled on engine/communityswitch.js, with two differences on purpose:
 * no file reads OFF (Josh: off until he has seen it on his own Kosmos), and a failed read is not retried, because it
 * only decides which screen opens and the next open reads it again.
 */

const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const FILE = path.join(store.ROOT, 'marketplace.json');

/** { on, ok }. No file is OFF and ok; an unreadable or malformed file is OFF and not ok. */
function read() {
  let raw;
  try { raw = fs.readFileSync(FILE, 'utf8'); }
  catch (err) { return err && err.code === 'ENOENT' ? { on: false, ok: true } : { on: false, ok: false }; }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return { on: false, ok: false }; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { on: false, ok: false };
  return { on: parsed.on === true, ok: true };
}

/** The file holds the position and nothing else, so a write replaces it whole (and so repairs a bad one). */
function setOn(on) {
  if (typeof on !== 'boolean') return { ok: false, because: 'that has to be on or off' };
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    store.saveFlushed(FILE, JSON.stringify({ on }) + '\n');
    return { ok: true };
  } catch {
    return { ok: false, because: 'we could not save that setting' };
  }
}

module.exports = { read, setOn, FILE };
