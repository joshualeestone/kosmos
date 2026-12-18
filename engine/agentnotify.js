'use strict';
/**
 * kosmos#11485 (Josh, 2026-12-18: "It would be cool if I could mute particular agents so I didn't get notifications
 * from them"): the agents the person has muted, by session name, kept on the board (store.ROOT/agent-notify.json) so
 * the Mac app, the web board and the phone all read one setting, as a project's level does (#7210).
 *
 * Two levels, 'all' and 'muted'. 'all' is never stored: an agent not in the list is 'all', as every agent was before.
 * 'muted' silences that agent's direct-message answers (sound, Mac banner, phone push) and keeps its unread count;
 * what it does not silence is decided in engine/phonenotify.js levelAllows.
 *
 * Shaped like engine/stars.js. Never throws to a caller. A file that cannot be read reads as nobody muted (never
 * quieter than the person chose), and is not overwritten from that empty reading.
 */
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const LEVELS = ['all', 'muted'];
const MAX_MUTED = 500;
// A session name as the board draws it: printable, no path separators, bounded. Anything else is refused, not stored.
const NAME_RE = /^[^\x00-\x1f\x7f/\\]{1,128}$/;

const file = () => path.join(store.ROOT, 'agent-notify.json');

/** { muted: string[], ok }. No file is nobody muted; an unreadable or malformed one is nobody muted with ok false. */
function read() {
  let raw;
  try { raw = fs.readFileSync(file(), 'utf8'); } catch (err) { return { muted: [], ok: !err || err.code === 'ENOENT' }; }
  try {
    const v = JSON.parse(raw);
    const muted = Array.isArray(v && v.muted) ? v.muted.filter((n) => typeof n === 'string' && NAME_RE.test(n)) : null;
    return muted ? { muted: [...new Set(muted)].slice(0, MAX_MUTED), ok: true } : { muted: [], ok: false };
  } catch { return { muted: [], ok: false }; }
}

/** One agent's level: 'muted' or 'all'. 'all' for anything not readable. */
function level(name) {
  if (typeof name !== 'string' || !name) return 'all';
  return read().muted.includes(name) ? 'muted' : 'all';
}

/**
 * Sets one agent's level. { muted, ok } after the change, or { refused } for a bad name or level. Setting the level it
 * already has changes nothing and is not an error.
 */
function set(name, lvl) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) return { refused: 'not an agent name' };
  if (!LEVELS.includes(lvl)) return { refused: 'notify must be one of: ' + LEVELS.join(', ') };
  const now = read();
  if (!now.ok) return { muted: [], ok: false };
  const muted = now.muted.filter((n) => n !== name);
  if (lvl === 'muted') {
    if (muted.length >= MAX_MUTED) return { refused: 'too many muted agents' };
    muted.push(name);
  }
  try {
    fs.mkdirSync(store.ROOT, { recursive: true });
    store.saveFlushed(file(), JSON.stringify({ muted }));
  } catch { return { muted: now.muted, ok: false }; }
  return read();
}

module.exports = { read, level, set, file, LEVELS, MAX_MUTED };
