'use strict';

/*
 * kosmos#11104: the board's update state as one read-only answer, for GET /api/update/state and through it
 * `kosmos update --status` on both CLIs (engine/updatestatewords.js words it).
 *
 * Why it exists: an agent verifying an update or a rollback on Windows read the update helper's journal file by hand,
 * or drove the window through UI Automation, because nothing gave it the current version, what was on offer, where a
 * rollback would go and how the last attempt ended (feedback collector, 2026-12-14, 0.8.60).
 *
 * Every fact comes from a call the status body already makes for the page (server.js buildStatusBody), plus a few
 * reads the page does not need (what is published, whether this is an install, the Windows journal). The facts are the
 * page's; the CLI's "nothing newer" is stricter than the page's "Up to date" (it keys on what is published, not on
 * what this board offers; see the follow-up on kosmos#11104). Nothing here starts a look, an install or a
 * rollback, and nothing is written: each getter is a read of what the update code already holds.
 *
 * `u` is engine/update.js's exports (passed in, so a test hands a fake and the route hands the real one). One getter
 * that throws leaves its own field null and the rest intact: one bad read must not hide the others.
 */

/** A version string, or null for anything else. */
function versionOf(o) { return o && typeof o.version === 'string' && o.version ? o.version : null; }
/** A string field, or null. */
function str(v) { return typeof v === 'string' && v ? v : null; }

/** The answer, from the update module `u` on `platform` (process.platform; a test names another). Pure apart from the
    getters it calls. */
function build(u, platform) {
  const read = (f) => { try { return f(); } catch { return null; } };
  const running = str(u && u.RUNNING);
  const look = read(() => u.lastLook());
  const manual = read(() => u.manualOffer());
  const attempt = read(() => u.lastAttempt());
  const journal = read(() => (typeof u.windowsJournalRead === 'function' ? u.windowsJournalRead() : null));
  return {
    platform: str(platform),
    running,
    // false when this Kosmos is not an install that updates itself (a source run, or a Windows bundle the updater does
    // not own); null when that could not be read, which the words never treat as false.
    installed: (() => { try { return u.installedRoot() ? true : false; } catch { return null; } })(),
    channel: str(read(() => u.updateChannel())),
    look: look && typeof look === 'object'
      ? { looked: look.looked === true, reached: look.reached === true, readable: look.readable === true,
        at: Number.isFinite(look.at) && look.at > 0 ? read(() => new Date(look.at).toISOString()) : null }
      : null,
    // What is published, whatever this board can do about it (available(): the cached look, never the network). The
    // words key "nothing newer" on this and the look, not on the offers below, which are also gated on this board.
    newer: versionOf(read(() => u.available())),   // a published version newer than the one running, else null
    offer: versionOf(read(() => u.installOffer())),
    // The three forms manualOffer gives: a command (Linux), a download (Windows under OneDrive or Program Files), or
    // the reason this board holds back (an install it does not run). Only those fields: nothing else is passed on.
    manual: manual && versionOf(manual)
      ? { version: manual.version, command: str(manual.command), download: str(manual.download), held: str(manual.held) }
      : null,
    rollback: versionOf(read(() => u.rollbackOffer())),
    rolledBackHere: running ? read(() => u.rolledBackTo(running)) === true : false,
    phase: str(read(() => u.updatePhase())),
    // The last attempt this board holds a record of: one under way (endedAt null), or one that ended without the board
    // coming back on a new version (a refusal, or a non-zero code). A success leaves no record (engine/update.js
    // lastAttemptView), so null means "no unfinished or failed attempt on record", never "the last update succeeded".
    attempt: attempt && typeof attempt === 'object'
      ? { startedAt: str(attempt.startedAt), endedAt: str(attempt.endedAt),
        code: Number.isInteger(attempt.code) ? attempt.code : null, because: str(attempt.because),
        refused: attempt.refused && typeof attempt.refused === 'object' ? str(attempt.refused.why) : null }
      : null,
    // Windows only: the update helper's own journal, which does record a success, and a helper that refused.
    journal: journal && typeof journal === 'object' && journal.state && journal.state !== 'none'
      ? { state: str(journal.state), phase: str(journal.phase), outcome: str(journal.outcome),
        because: str(journal.because), rollback: journal.rollback === true, at: str(journal.at), to: str(journal.to) }
      : null,
  };
}

module.exports = { build };
