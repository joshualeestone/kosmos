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
 * ruling). The page sends at most once a minute while it is open (web/index.html BOARD_OPEN_AGAIN_MS); every send is
 * written, so the time kept is always the latest one the board was told.
 *
 * Its own file, `<data>/board-open.json`, not under task-chats/: the room's progress allowance (engine/messages.js)
 * counts a recently written file there as a step forward, and the person looking at the board is not one.
 */

const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const FILENAME = 'board-open.json';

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

/** Record that the board is on the person's screen now. Returns the ISO time written, or null when it could not be
 *  written (never throws: a failed record must not break the page). Saved with store.saveFlushed, replacing the one
 *  before. */
function markOpen(at = Date.now()) {
  const ms = at instanceof Date ? at.getTime() : Number(at);
  if (!Number.isFinite(ms)) return null;
  const iso = new Date(ms).toISOString();
  try {
    fs.mkdirSync(path.dirname(openFile()), { recursive: true });
    store.saveFlushed(openFile(), JSON.stringify({ at: iso }) + '\n');
    return iso;
  } catch {
    return null;
  }
}

module.exports = { markOpen, openAt, openFile };
