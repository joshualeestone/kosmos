'use strict';

/**
 * kosmos#11912 (feedback 12-27, after kosmos#11611): when the person's board was last on their screen, so an agent whose
 * for-you hold still reads "its question not shown on the person's screen yet" can tell "they have not looked at the
 * board at all since I asked" from "they looked, but this hold was not drawn" (engine/tasklist.js shownWords).
 *
 * WHAT "OPEN" MEANS HERE: the board's page was on a visible tab that had the focus (web/index.html boardOpenSweep, the
 * same gate as holdShownSweep). It says nothing about what was on the page, and nothing about reading.
 *
 * ONLY THE LATEST TIME IS KEPT, one small file, overwritten: no history of when the person looked (Splinter, 12-27
 * 17:46). And it is for the agent's words only: nothing on the person's own screens draws it (the 12-17 simplification
 * ruling). The page sends at most once a minute while it is open, and a time less than a minute old is not rewritten,
 * so the file is written at most about once a minute.
 *
 * Its own file, `<data>/board-open.json`, not under task-chats/: the room's progress allowance (engine/messages.js)
 * counts a recently written file there as a step forward, and the person looking at the board is not one.
 */

const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const FILENAME = 'board-open.json';
const AGAIN_MS = 60 * 1000;   // a time this recent is kept as it is

function openFile() {
  return path.join(store.ROOT, FILENAME);
}

/** When the person's board was last on their screen, as an ISO string, or null (none recorded, or unreadable). */
function openAt() {
  try {
    const o = JSON.parse(fs.readFileSync(openFile(), 'utf8'));
    return o && typeof o.at === 'string' && Number.isFinite(Date.parse(o.at)) ? o.at : null;
  } catch {
    return null;
  }
}

/** Record that the board is on the person's screen now. Returns the ISO time kept (the one already kept when it is
 *  less than a minute older than now, or later than now), or null when it could not be written (never throws: a failed record must not break the page).
 *  Written whole and renamed into place, replacing the one before. */
function markOpen(at = Date.now()) {
  const ms = at instanceof Date ? at.getTime() : Number(at);
  if (!Number.isFinite(ms)) return null;
  const before = openAt();
  const beforeMs = before ? Date.parse(before) : NaN;
  // An earlier time than the one kept (a clock set back) never moves it back either.
  if (Number.isFinite(beforeMs) && ms - beforeMs < AGAIN_MS) return before;
  const iso = new Date(ms).toISOString();
  const file = openFile();
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ at: iso }) + '\n');
    fs.renameSync(tmp, file);
    return iso;
  } catch {
    try { fs.unlinkSync(tmp); } catch { /* never written */ }
    return null;
  }
}

module.exports = { markOpen, openAt, openFile, AGAIN_MS };
