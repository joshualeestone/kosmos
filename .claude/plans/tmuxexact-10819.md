# tmuxexact-10819: a tmux read for a closed agent never answers with another agent's window

Card: kosmos#10819 (claimed: raiden, from Splinter via Liu Kang m9618).

## Finished means

- The supervisor's reads and writes aimed at its own session by name answer nothing once that session is gone, and
  never land on a session or window whose name begins the same (`sam` vs `samantha`, or a window called `sam`).
- Every other script that talks to tmux was checked for the same loose target form, and the list of what was checked is
  on the card.
- A test with sessions `sam` and `samantha` shows it, and fails on today's main.

## What was measured (private tmux socket, never the person's server)

tmux 3.7c (Homebrew) and 3.5a (the Kosmos bundle on this Mac), sessions `ann2-discord`/`samantha` and `bob-discord`/`bob`
holding a window named like the asked-for session:

| spelling     | has/kill-session | list-panes (-s or not) | list-windows | show/set-option | new-window, kill-window | pane commands (send-keys, capture-pane, kill-pane, respawn-pane) |
|--------------|------------------|------------------------|--------------|-----------------|-------------------------|------------------------------------------------------------------|
| `name`       | prefix           | prefix + window name   | prefix       | prefix + window | prefix + window name    | prefix + window name                                             |
| `=name`      | exact            | **prefix + window name** | exact      | rejected        | **prefix / window name** | rejected ("can't find pane")                                     |
| `=name:`     | exact            | exact                  | exact        | exact           | exact                   | exact                                                            |
| `name:W.P`   | -                | prefix                 | -            | -               | -                       | prefix (capture-pane read samantha's screen)                     |
| `=name:W.P`  | -                | exact                  | -            | -               | -                       | exact                                                            |

`display-message -p -t =name` answers rc 0 with empty fields, never another session's. `attach -t name` attached to
`samantha` once `sam` was gone; `attach -t =name` says "can't find session".

## Changes

1. `bin/agent-supervisor.sh`: the six `list-panes -s -t "$TARGET"` become `"$TARGET:"`; the two `show-options -t
   "$SESSION"` claim reads and the two `set-option -t "$SESSION"` claim writes become `"$TARGET:"` (this closes the
   adopt-path race an old comment called unfixable). The spelling comment is corrected. has-session / kill-session keep
   `"$TARGET"` (exact for them).
2. `engine/status.js`: a row's target is `<session>:<w>.<p>` (no `=`), so every direct tmux read of it (capture,
   colour capture, pane pid, pane session record, login read, CCD read) goes through a new `exactPane()` that adds `=`
   unless the target is already exact or an id. Test seams still receive the raw target.
3. `engine/terminal.js`: the Terminal window attaches to `=<session>`.
4. `engine/tmuxsignin.js`: `list-panes -t '=' + session + ':'` and `kill-session -t '=' + session`, with the comment
   corrected. Its tmux is private with one session, so this is consistency, not a live risk.

## Found in the second review (exactpane-10819's author)

- `tools/test-linux-restart-async-live-6183.sh` asked `list-panes -s -t "=" + name`, not exact for list-panes; now
  `"=" + name + ":"`. A Linux CI test tool, so small, but it was missing from the sweep.

## Found and split out: kosmos#10841

`install/setup.sh` (uninstall) reads the owner mark with `show-options -t "=$_name"`, which tmux REJECTS, so the owner is
always empty and neither the plist loop nor the sweep has ever stopped a session. The read is one character to fix, but
it turns on a kill path that has never run: an uninstall run from an agent's own window would kill its own session
part-way through, and a sandboxed uninstall could reach real agents. That needs its own guard and review, so it is
kosmos#10841 (merged in #10882 since) and this branch leaves setup.sh as it is.

## Checked and left as they are (already exact, or no other session can be there)

- `engine/chat.js` (`'=' + card.target`), `engine/connect.js` (`=kosmos-connect` / `=kosmos-connect:`),
  `engine/linkwindow.js` (`=session:` then the session id), `engine/permgrow.js` (window id or `=session:window`),
  `engine/remove.js` (`=session` on kill/has-session), `engine/sessionccd.js` (`=name` on show-environment, exact;
  display-message only prints a marker), `engine/messages.js`, `install/kosmos`, `.githooks/prepare-commit-msg`
  (`$TMUX_PANE`, a pane id).
- Private sockets holding one session: `engine/agysignin.js`, `engine/musesignin.js` (`-L` socket per sign-in),
  `tools/claude-redraw.js` (`-S` test socket).
- Test-only: `tools/test-linux-systemd-live-4918.sh` (fixed unique names on a CI runner), `tools/fed-own-e2e.js` and
  `tools/fed-two-e2e-9740.js` (probe a wrapper with a dummy target `x`).
- `list-panes -a`, `list-sessions`, `list-windows -a` callers name no target.

## Test

`supervisor.exacttarget-10819.test.js`, real tmux on a private socket: SUPERVISOR (every by-name command copied out of
the shipped script, count held at 6/2/2), its control (sam present: reads sam's own), and BOARD (status.js reads, plus
every tmux `-t` in status.js pinned with exactPane, count held at 10). On today's main SUPERVISOR and BOARD fail; the
control passes on both. `server.launch-terminal-2129.test.js` updated to the exact spelling.
All three tests need a real tmux, so all skip on Windows; `tools/windows-tests.js` lists the file in ALL_SKIP_OK with why.

## Order with the other branches

Rebased on main at a771750c91, which has #10820 (stopleft-10812) and #10882 (uninstallstop-10841). The first plan was to
wait for #10811 (heldclaude-10781, also touches the supervisor) too. It has not moved since 2026-12-11, so this goes
first (Liu Kang, 2026-12-14). #10811 merges cleanly with this. If it adds a tmux call of a counted kind that names the
session, the count test goes red: the call needs `"$TARGET:"` (`=name:`) and the count raised.

After the rebase every tmux `-t` in the non-test code was searched again: no loose target added on main since.
