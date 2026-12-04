# linuxsock-9898: the two Linux live tests name their tmux socket when they end their server

Card: #9898. A condition of wiring its write-time guard (claude-setup, branch tmuxgate-9898): Splinter, 12-04 09:59,
"only after the two Kosmos Linux test scripts name their socket".

## What changes

`tools/test-linux-systemd-live-4918.sh` (three lines) and `tools/test-linux-restart-async-live-6183.sh` (one line)
end their private tmux server with a bare `"$TMUX_BIN" kill-server`. They now write
`"$TMUX_BIN" -S "$TMUX_SOCK" kill-server`, with `TMUX_SOCK="$TMUX_TMPDIR/tmux-$(id -u)/default"` set right after the
private `TMUX_TMPDIR` is made. Nothing else in either script changes: the agents the tests start still find the
server through `TMUX_TMPDIR`, as the product does.

## Why

- The bare form is only as safe as the `export TMUX_TMPDIR` and `unset TMUX` lines above it. #6857 measured that tmux
  falls back to `/tmp/tmux-<uid>/default` when the `TMUX_TMPDIR` folder is gone. With `-S` the call reaches this
  test's server or nothing.
- The guard of #9898 reads text and does not follow what `unset TMUX` reaches, so it refuses the bare form when an
  agent runs or rewrites these scripts on the fleet Mac. With this change it passes both (measured against the
  guard at afb8f4a4).

## Rejected

- Teaching the guard to accept a bare kill-server after `unset TMUX`: it would have to prove the unset is reached
  on every path and that the folder still exists, which is the check #6857 gave up on after eleven rounds.

## Not measured

- **The scripts themselves have not been run.** They are Linux-only live tests (`linux-systemd.yml`); here only
  `bash -n` passes. The premise that tmux on Linux puts the default socket at `$TMUX_TMPDIR/tmux-<uid>/default` is
  tmux's documented behaviour and the same on this Mac; if it were wrong the kill would reach nothing (the line ends
  in `|| true`), the server would be left for `rm -rf` of its folder, and the test's own result would not change.
  That is the weakest premise: a leftover server on the CI box would not show as a failure.

## What stays as it was (review round 1)

Every other tmux line in the two scripts (the has-session and kill-session lines of the 4918 script, and the engine's
own calls) still reaches its server through `TMUX_TMPDIR` with `TMUX` unset, which both scripts do near the top. Those
lines act on one named test session, not on a server, so the worst case if the scratch folder vanished mid-run
(tmux then falls back to the default socket, #6857) is one session name not found. Only the lines that end a whole
server name the socket.

## Tests

`tools.every-test-runs.test.js`, `engine/tmux-kill-helper-6857.test.js`, `engine/tmux-kill-socket-6857.test.js`:
14 of 14 pass on this branch. The Linux workflow is the real test.
