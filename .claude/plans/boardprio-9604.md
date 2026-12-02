# boardprio-9604: the Mac board runs as launchd Interactive

Finished means: the installer suite asserts the written plist's ProcessType is Interactive (by plutil, not by grep), and
the agents' jobs stay Standard. That a real install's job then reads `spawn type = interactive (4)` in launchctl is a
one-time check by hand on a real install (the suite never registers a launchd job), measured for the key itself with
throwaway jobs before building.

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
  the agents later join, and their builds would run Interactive. Fixed: the sign-in runs its own tmux server, as the Antigravity and Muse
  sign-ins already do (the form it takes is under iterations 2 and 3).
- Upgrade residual: a kosmos-connect session left on the shared socket by an older version is not ended by the new
  kill() (it looks on the private server); status.js already hides that name from the agent list.
- Existing installs get ProcessType Interactive at their next login, not at the update (the installer never reloads
  a running board). Said on the card; the release note must say it too.
- The board WATCHDOG's job stays Standard on purpose: it is a short check on an interval, not what a person waits on.

## Review iterations 2 and 3
- The sign-in's own server is a named tmux socket (-L, kosmos-signin-<home hash>, as tmuxsignin.homeSocket names the
  other sign-ins'), in tmux's own private folder, which tmux makes private and checks is ours. The name travels as
  opts.tmuxSocket and run() puts it in front (tmuxArgv), so the tests that pin the subcommand first still hold.
- The test drives a code and a cancel, and requires a new-session, capture-pane, send-keys and kill-session, each
  naming that socket; tmuxArgv has its own test.
- Linux: the same tmux() runs there, so the Linux sign-in moves off the shared socket too. Harmless (the agents never
  used it) and outside this card's Mac scope; stated so nobody is surprised.
- Upgrade leftover: a kosmos-connect sign-in left running on the shared socket by an older version is neither seen nor
  ended by the new one. Tracked under "Finished means" below so the release note cannot drop it.

## Finished means (release)
The release note for the version carrying this says: the board's new priority takes effect at the next login, and a
Claude sign-in left open across the update keeps its old window until the computer restarts.

## Review iteration 4
- The socket-name override (AGENT_WORKFORCE_CONNECT_SIGNIN_SOCKET) is set by nothing today; the comment says so. The
  tests never reach a real tmux (since iteration 5 one goes below the runner seam, through a fake program call).
- The release-note obligation (next-login effect; a sign-in left open across the update) is now on the card too.
- The private server reads the person's tmux config, as the shared one did; not a change, noted.

## Review iteration 5
- The sign-in's server reads no config (-f /dev/null), as the Antigravity and Muse sign-ins' do: it is new for each
  sign-in, so a person's config, or a plugin that restores saved sessions when a server starts, would run again in it.
- run() now calls the program through a test seam (setExecForTests); a test checks the argv run() really hands it,
  so dropping tmuxArgv from run() fails a test. setDryRun accepts that seam as "injected", as it does a runner.
- test-support/fake-tmux.sh skips `-f <file>` and `-L <name>` before the command, as it skips `-u`.
- Accepted, not changed: a harness whose tmux wrapper adds its own -L would be overridden by ours (tmux takes the last);
  no harness drives the Claude sign-in that way today.

## Review iteration 6
- docs/browser-checks/live-connect.js (a real Claude sign-in in a sandbox) cleaned up only the `default` socket in its
  private TMUX_TMPDIR; it now ends the sign-in's named socket there too, and its keep-for-a-look hint names it.
- Taking the exec seam away (setExecForTests(null)) re-arms dry-run, as setRunner(null) does, and resetForTests restores
  the real program call: the interlock holds in any teardown order (tested). resetForTests leaves dry-run as it was
  (see the final validation below).
- The driver test counts kills after the cancel, so it is cancel's own kill that is checked.

## Review iteration 7
- engine.reachable.test.js: runForTests is excused as a test seam, and the setExecForTests entry now names connect.js
  too, so neither passes by sharing museinstall's name.
- The card's round-1 comment described the first form of the sign-in's server; a correction is on the card.

## Review iteration 8 (converged)
- Other long-lived children the board starts also inherit Interactive now: the installer during an update
  (engine/update.js) and `kosmos restart --force` (engine/boardrestart.js). Neither starts the agents' tmux server:
  agents come up through `launchctl bootstrap` into their own Standard jobs (engine/create.js), and the installer runs
  no `tmux new-session`. Swept in review; nothing else hosts the agents.

## Final validation (6j), first run: red, fixed
- test:pre-pr at 8396d38ffd failed engine/connect.willinstall-1556.test.js (2 tests), green alone on main and red alone
  here: iteration 6 had made resetForTests turn dry-run on when no runner was set, and that suite runs its own stand-in
  claude binaries after a reset. resetForTests now restores only the program call; the seam's own removal still re-arms
  dry-run. Both files green alone (12/12, 115 + 1 skipped); validation re-run.
