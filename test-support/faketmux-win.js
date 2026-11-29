'use strict';
/**
 * kosmos#8378 group 5 (kosmos#9262): fake tmux's READS, served in process on Windows.
 *
 * Board route tests stage their board through test-support/fake-tmux.sh, set as AGENT_WORKFORCE_TMUX_BIN. It is a
 * `#!/bin/sh` script, which Windows cannot run, so on Windows every read the board makes of it fails and /api/status
 * answers 500 "we could not run tmux at all on this computer" (measured on GitHub's Windows runner, run 46119452790),
 * while the same board with its panes served through engine/status's own seams (as test-support/fleet.js install()
 * does on every platform) answers 200.
 *
 * serveOnWindows() does, on Windows only, what fake-tmux.sh does for the two reads engine/status makes of it, from the
 * same files and with the same defaults (only these; see below):
 *   list-panes    the lines in AGENT_WORKFORCE_FAKE_PANES, or none (an empty board), read on every call so a test that
 *                 rewrites the file sees it, as the script does;
 *   capture-pane  the text in AGENT_WORKFORCE_FAKE_SCREEN, or empty;
 *   display-message  "whose session is this pane in" (engine/messages.js paneSession, through its setRunner seam):
 *                 fixture-discord, for any pane, as the script answers #{session_name}.
 * It installs them through status.setPaneSource and status.setPaneCapture, and test-support/fleet.js restore() returns
 * to them (current()) instead of to "none" when this process installed them (otherwise to none, as before), so a test
 * that installs and restores a fleet keeps a board it can read.
 * On macOS and Linux it does nothing, so the script stays what those tests run.
 *
 * 🛑 WHAT A GREEN WITH THIS MEANS (review round 3): the rows are fake tmux's, tmux-shaped, so on a Windows host every card
 * is a MAC card (win32roster.isWin32Pane is false: reachedByChannel false, delivery through tmux, the Mac capture and
 * state arms). A real Windows board lists only claude.exe rows (engine/win32roster). So a green here means "the route is
 * reachable and answers on a Windows host", NOT "the Windows board behaves this way". Tests that inject their own tmux
 * runner (chat.setRunner, as server.swarm-3564 does) and check tmux delivery pass on Windows only because the cards are
 * Mac cards. The Windows-shaped way, win32roster.rowLine rows and delivery through the supervisor (as
 * server.dm-outage-send-9087 does), is kosmos#9262's fix, and this does not close it.
 *
 * Two older Windows pane-source shims on main do part of this inline: server.test.js (setPaneSource wrapped so null
 * becomes '') and server.disconnect-stop-2570.test.js (reads its panes file). They were left as they are.
 *
 * kosmos#9262: serveChatOnWindows() (opt-in, separate) also serves engine/chat's tmux calls, its window reads before a
 * send and the send's writes, from fakeTmuxCall, the script's answers in process. serveOnWindows alone does not.
 *
 * ⚠️ What it does not stand in for, so nobody reads more into a green than it holds:
 *   - any module's tmux calls other than engine/chat's (serveChatOnWindows) and the reads above: new-session and
 *     kill-session come from engine/create and engine/remove through their own runners, which a test injects.
 *   - a Windows delivery: on Windows the board delivers a real Windows agent's message through its supervisor, not
 *     tmux; see the note above.
 *   - through serveOnWindows, its other reads: list-sessions (AGENT_WORKFORCE_FAKE_SESSIONS) and the pane_current_path
 *     folder read (AGENT_WORKFORCE_FAKE_PANE_FOLDERS), which fakeTmuxCall answers only for chat's runner.
 *   - messages.resetForTests() clears the pane-session runner, and status.setPaneSource(null) the pane list; a file that
 *     calls either falls back to the script after, silently (fleet.restore() does not: it returns here).
 *   - In a board child (test-support/faketmux-win-preload.js) only the roster and screen are switched to the fixture:
 *     the board's other Windows roster calls (win32roster.cachedRun's read problem, refreshAsync, which the known-agent
 *     check uses) still run the real `claude agents --json` read, against whatever AGENT_WORKFORCE_CLAUDE_BIN names.
 *   - It does not make a Windows board read tmux: on Windows the product's own roster is engine/win32roster; this only
 *     lets a route test reach the route.
 */
const fs = require('node:fs');

let source = null;
let capture = null;

function readOr(file, fallback) {
  if (!file) return fallback;
  try { return fs.readFileSync(file, 'utf8'); } catch { return fallback; }
}

/** On Windows, serve fake tmux's pane list and screen through engine/status's seams; elsewhere, nothing. */
function serveOnWindows(platform = process.platform) {
  if (platform !== 'win32') return false;
  const status = require('../engine/status');
  source = () => readOr(process.env.AGENT_WORKFORCE_FAKE_PANES, '');
  capture = () => readOr(process.env.AGENT_WORKFORCE_FAKE_SCREEN, '');
  status.setPaneSource(source);
  status.setPaneCapture(capture);
  require('../engine/messages').setRunner(() => ({ ok: true, session: 'fixture-discord' }));
  return true;
}

/** What test-support/fake-tmux.sh answers for one call, as engine/chat's runner seam returns it ({ran, spawnFailed,
    status, out, err}), so the script's answers can be served in process where the script cannot run. Same files and
    defaults as the script: capture-pane is AGENT_WORKFORCE_FAKE_SCREEN or empty; display-message is fixture-discord for
    a #{session_name} format and the three-field line (Claude Code's version, no claim, not in a mode) otherwise;
    list-panes and list-sessions read their files; everything else (send-keys, set-buffer, paste-buffer, delete-buffer)
    succeeds and prints its arguments joined by spaces. The script's echo may also expand backslash escapes in them; this
    does not, so a test asserting a write's printed text with a backslash in it would see the two differ. */
function fakeTmuxCall(args) {
  const a = Array.isArray(args) ? args.slice() : [];
  if (a[0] === '-u') a.shift();
  const all = a.join(' ');
  const ok = (out) => ({ ran: true, spawnFailed: false, status: 0, out, err: '' });
  switch (a[0]) {
    case 'list-panes':
      if (all.includes('pane_current_path')) return ok(readOr(process.env.AGENT_WORKFORCE_FAKE_PANE_FOLDERS, ''));
      return ok(readOr(process.env.AGENT_WORKFORCE_FAKE_PANES, ''));
    case 'list-sessions': return ok(readOr(process.env.AGENT_WORKFORCE_FAKE_SESSIONS, ''));
    case 'capture-pane': return ok(readOr(process.env.AGENT_WORKFORCE_FAKE_SCREEN, ''));
    case 'display-message': return ok(all.includes('#{session_name}') ? 'fixture-discord\n' : '2.1.212\t\t0\n');
    default: return ok(a.join(' ') + '\n');
  }
}

/** On Windows, also serve engine/chat's tmux calls (its window reads before a send, and the send itself) from
    fakeTmuxCall, through chat.setRunner; elsewhere nothing, so the script stays what those tests run. Separate from
    serveOnWindows because a runner takes chat out of dry-run: only a file that means to deliver should call it.
    ⚠️ The same limit as serveOnWindows: the cards are Mac-shaped, so this delivers through chat's tmux path, NOT the
    Windows supervisor pipe. A green says the route delivers on a Windows host, not that a Windows board does. */
function serveChatOnWindows(platform = process.platform) {
  if (platform !== 'win32') return false;
  require('../engine/chat').setRunner(fakeTmuxCall);
  return true;
}

/** For a board a test starts as a child process: on Windows, the node arguments that load the preload, which calls
    serveOnWindows() in that child before server.js runs; elsewhere none, so the child's argv is what it always was. */
function childArgs(platform = process.platform) {
  return platform === 'win32' ? ['--require', require('node:path').join(__dirname, 'faketmux-win-preload.js')] : [];
}

/** The seams serveOnWindows installed, for fleet.restore() to return to; nulls when it did not run. */
function current() { return { source, capture }; }

/** Forgets what serveOnWindows installed here (not the engine seams themselves), for a test of this helper. */
function reset() { source = null; capture = null; }

/** What test-support/faketmux-win-preload.js does in a board child, here so a test can run it with a platform: serve
    fake tmux's reads, then have win32roster.make and win32capture.make hand them back, since a board starting on Windows
    wires its own roster and live state over the seams. Returns whether it did anything (only on Windows). */
function installForChild(platform = process.platform) {
  if (!serveOnWindows(platform)) return false;
  require('../engine/win32roster').make = () => source;
  require('../engine/win32capture').make = () => capture;
  return true;
}

module.exports = { serveOnWindows, serveChatOnWindows, fakeTmuxCall, current, reset, childArgs, installForChild };
