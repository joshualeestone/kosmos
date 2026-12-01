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
