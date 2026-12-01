# boardprio-9604: the Mac board runs as launchd Interactive

Finished means: a fresh Mac install's com.kosmos.board job reads `spawn type = interactive (4)`, the agents' jobs stay
Standard, and the installer suite asserts the written plist's ProcessType by plutil, not by grep.

- install/setup.sh: `<key>ProcessType</key><string>Interactive</string>` in the board's login-job heredoc (comment free of
  `$` and backticks, guarded by tools/test-plist-heredoc-clean.sh). The "content does not change between versions"
  comment in the already-loaded arm is corrected: an existing install picks the key up at its next login.
- install.board-job.test.js: asserts the key in the installer text.
- tools/test-install.sh: reads ProcessType from the sandbox-written plist with plutil.

Measured before building (on the card): no key = Standard = daemon (3); Interactive = interactive (4); agents daemon (3).
Weakest premise: that CPU/IO limits caused the stall. Not proven by a load test (a CPU hog on the shared fleet Mac
would slow every agent). Out of scope: Linux, Windows, ask 2 (busy message, remote progress).

## Review iteration 1 (12-01 10:2x)
- A launchd class is inherited however far a child detaches (measured with throwaway jobs: a double-forked, setsid
  grandchild of an Interactive job ran at pri 31, its Standard twin at 20). The Claude sign-in (engine/connect.js)
  started tmux on the SHARED default socket, so on a cold machine an Interactive board would have started the server
  the agents later join, and their builds would run Interactive. Fixed: the sign-in's tmux() runs every call with
  TMUX_TMPDIR=<store.ROOT>/signin-tmux and TMUX emptied (tmux prefers $TMUX's socket), so its server is private, as the
  Antigravity and Muse sign-ins' already are. The argv is unchanged, so the tests that pin it by position still hold.
- Upgrade residual: a kosmos-connect session left on the shared socket by an older version is not ended by the new
  kill() (it looks on the private server); status.js already hides that name from the agent list.
- Existing installs get ProcessType Interactive at their next login, not at the update (the installer never reloads
  a running board). Said on the card; the release note must say it too.
- The board WATCHDOG's job stays Standard on purpose: it is a short check on an interval, not what a person waits on.
