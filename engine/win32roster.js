'use strict';
/**
 * The win32 roster provider: the Windows source for `status.setPaneSource` (#570).
 *
 * On a Mac the roster comes from `tmux list-panes` formatted as PANE_COLUMNS.
 * Windows has no tmux. `claude agents --json` is the server-invokable
 * replacement (windows-orchestrator proved it on the box, and it needs no
 * running agent): it lists the machine's Claude sessions with
 * { pid, cwd, kind, startedAt, sessionId, name, status }. This module turns that
 * JSON into the exact PANE_COLUMNS tab-separated text `status.parsePanes`
 * already reads, so the entire engine ownership + classification path is reused
 * UNCHANGED behind the source seam ("replaces where the TEXT comes from, never
 * what is done with it").
 *
 * 🛑 TWO FAIL-CLOSED PROPERTIES, because `claude agents --json` lists EVERY
 * Claude session including the operator's own, and the board must manage only
 * Kosmos's:
 *   1. EMIT ONLY RECORDED SESSIONS. A row is produced only for a live session
 *      whose sessionId is in `win32sessions` (the Kosmos-created record). An
 *      unrecorded session -- the operator's own -- is never emitted, so no code
 *      path on the board ever touches it.
 *   2. command = "claude.exe", NOT a version string. `status.isClaudeCommand`
 *      accepts "claude.exe" so an emitted row classifies as a real agent
 *      (typeable / restartable), but `status.isNativeClaude` matches ONLY a
 *      three-segment version (e.g. 2.1.212), so the ownership PROCESS arm
 *      (`isNativeClaude(command)`) does NOT fire on a synthesized row.
 *
 * 🛑 PROPERTY 1 IS THE LOAD-BEARING ONE; PROPERTY 2 IS NOT AN INDEPENDENT
 * BACKSTOP. It is tempting to say "even if an unrecorded row were emitted, the
 * process arm could not claim it, so property 2 alone is a safety net." That is
 * FALSE, and stating it would invite someone to lean on property 2. `isNamedOurs`
 * has a legacy arm that matches a session NAME ending in `-discord`, entirely
 * independent of the claim column and of the command -- so an unrecorded row
 * named `*-discord` with an empty claim WOULD read as ours despite property 2.
 * Property 2 defeats only the isNativeClaude PROCESS arm; it does not neutralize
 * the `-discord$` NAME arm. What actually closes the hole is property 1: an
 * unrecorded session is never emitted at all, so no such row exists to be claimed
 * by any arm. Operator `claude agents --json` sessions are named like `agent1-d2`,
 * not `*-discord`, so this is not reachable today -- but the guarantee is
 * property 1, and property 2 is a defense-in-depth that narrows, not closes.
 *
 * ⚠️ A read failure returns NULL, never "". `listPanes` treats null as "we could
 * not see what is running" and refuses honestly, exactly as a failed
 * `tmux list-panes` does. Returning "" would report an empty machine off a look
 * that never happened -- the false-zero this whole module family exists to stop.
 */
/* 📌 THE JOIN MOVED OUT, THE POLICY STAYED. Everything above about WHICH
   sessions may be emitted is still this module's rule; what it no longer owns is
   the DERIVATION of "live session + ownership record -> the board's name", which
   `engine/win32live` now holds as the single definition for all three win32
   readers (this one, win32capture, runningas). The two fail-closed properties are
   unchanged and enforced there -- see win32live's header, which re-states them
   and the re-applied validId/validName gates. `flat` and `defaultRun` moved with
   it because they are part of that read, not part of PANE_COLUMNS formatting. */
const win32live = require('./win32live');

/* The synthesized command. See the header: classifies as a Claude agent via
   isClaudeCommand, but is NOT a version string, so the ownership process arm
   (isNativeClaude) stays off and the claim is the sole ownership evidence. */
const WIN32_COMMAND = 'claude.exe';

/**
 * Build the paneSource function to hand to `status.setPaneSource` on win32.
 *
 * @param {object} [opts]
 * @param {() => (Array|null)} [opts.run] the `claude agents --json` reader,
 *   injectable for tests; returns the parsed array or null on failure.
 * @param {{ read: () => object }} [opts.record] the ownership record (default
 *   the real win32sessions), injectable for tests.
 * @returns {() => (string|null)} a paneSource: PANE_COLUMNS text, or null on a
 *   failed look.
 */
function make(opts) {
  const run = opts && typeof opts.run === 'function' ? opts.run : undefined;
  const record = opts && opts.record ? opts.record : undefined;
  return function win32PaneSource() {
    // THE join, not a copy of it. Every fail-closed gate (recorded-only, validId,
    // validName) and the recorded-name-then-live-name resolution live in
    // win32live, so the name emitted here is the SAME STRING win32capture and
    // runningas look a session up by -- by construction rather than by comment.
    const owned = win32live.entries({ run, record });
    // NULL, not "": a failed look must refuse, never read as an empty machine.
    if (owned === null) return null;
    const lines = [];
    for (const e of owned) {
      // PANE_COLUMNS order: session \t pane \t command \t inMode \t claim \t runner \t title
      // pane "0.0" (one synthetic pane per session); inMode "0" (never copy-mode
      // -> typeable); command WIN32_COMMAND (agent, not process-arm-ours); claim
      // = name (ownership, and it must MATCH the session column for
      // status.isNamedOurs, so the same value is written twice on purpose);
      // title = name (state comes from the capture seam, not the roster).
      lines.push([e.name, '0.0', WIN32_COMMAND, '0', e.name, e.runner, e.name].join('\t'));
    }
    // Trailing newline so the last row parses like every other (matches tmux's
    // own output shape); an empty roster is a valid, readable answer (no agents),
    // which is what unblocks create's "couldn't check which agents are running".
    return lines.length ? lines.join('\n') + '\n' : '';
  };
}

/* `defaultRun` and `flat` are NOT re-exported from here any more. They live in
   `engine/win32live` with the join they belong to, and a passthrough would be a
   second NAME for one thing -- the softer form of the duplication this change
   removes. Nothing outside this file ever used them (measured across the repo);
   `WIN32_COMMAND` is still exported because `status.js` reads it. */
module.exports = { make, WIN32_COMMAND };
