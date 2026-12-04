# fixtureos-9889: the 8 page checks whose own setup assumed a Mac (kosmos#9889, Splinter's item 2)

On ubuntu-latest (run 47340872074) these were red twice and green on macos-latest (47307360826), and the cause was the check, not the board:
- render-made-before, render-stale-auth-1930, render-start-agent-3410, render-personal-instr-4446, render-model-change, render-switch-claude-5091: wrote the agent's job as a launchd plist (create.plistPath/plistFor). A Linux board reads a systemd unit, so the agent read as never recorded. Now test-support/jobfixture.js jobPath/jobFor (#5432), which returns exactly plistPath/plistFor on a Mac.
- live-connect: defaulted to /opt/homebrew/bin/tmux. Now `connect.tmuxBinPath()`, the driver's pick (Homebrew's on a Mac, PATH then the system folders on Linux; AGENT_WORKFORCE_TMUX_BIN still wins). The probe run below measured an earlier hand list that picked the same /usr/bin/tmux on ubuntu.
- (REVERTED, see Result) render-update-toast: its fake release host served only /dist/latest.json. Its install layout's runtime/bin/node is a regular file, so a Linux x64 board counts as the Linux family (manifest-verify ownsLinuxNode) and reads only latest-linux.json (#7281). The host now serves that too, with the sha256 and versioned name readManifest requires.

## Proof
ubuntu-latest run of exactly these 8 (probe branch, not for merge), each green twice is the bar, with run 47307360826 as the Mac control. The Mac arm is measured, not assumed: all seven changed checks green on this Mac at 998b02318b (queued-heavy, 13:10).
A check that stays red on Linux for a product reason moves class in mac-only.txt (linux-board) rather than off the list.

## After
(SUPERSEDED: #9905 merged first, so this branch takes the six off itself; see "After #9905 merged".) Each check green on ubuntu comes off docs/browser-checks/mac-only.txt (lever 2's list, branch maconly-9889) in whichever PR merges second.

## Result (probe run 47374203373, ubuntu-latest, the 8 only)
Green on Linux, so off mac-only.txt: live-connect, render-made-before, render-model-change, render-personal-instr-4446, render-stale-auth-1930, render-switch-claude-5091.
Still red, stay on the list with a new reason:
- render-update-toast: with the Linux pointer served it got an offer, but a Linux board's offer is manual (#7938, #7935): the chip reads "An update is available in Settings, Updates" with no Update button, and the check drives that button. linux-board, not a fixture. The pointer change was reverted (it does not make the check green).
- render-start-agent-3410: on Linux the REAL FOUND.NONE start is refused before systemctl runs: a sandboxed board (AGENT_WORKFORCE_LAUNCH, no AGENT_WORKFORCE_SYSTEMD_DIR) gets linuxjob SANDBOX_REFUSED, shown as "systemd did not start its service"; on a Mac the sandbox makes launchctl a dry run. Stays mac-fixture. Next step, not on this branch: jobfixture.systemdStub() (#5500) may let it pass on Linux, and needs a Linux run to prove.

## After #9905 merged (2026-12-04 13:01, f3bcefefa0)
- Rebased onto main. Took the 6 now-green names off `docs/browser-checks/mac-only.txt` (38 to 32 lines). `render-start-agent-3410` stays: its cause is a real systemctl start, which this branch does not touch.
- Fixed the workflow header's class counts, which read 16/8 on main where the list says 17/7 (update-toast moved to linux-board, #7938), and said the six came off.
- Focused: tools.browser-checks-mac-only.test.js plus the three meta tests 30/30; workflow invariants hold.

## Challenge loop, iteration 1
- live-connect now takes tmux from `connect.tmuxBinPath()`, the driver's own pick, instead of a hand list, so the runnable check and the exit-time kill use the binary the driver runs. The exit handler kills nothing when the check ended before stage 3 picked one (no server was started then).
- Dropped the now-unused `create` requires in render-personal-instr-4446 and render-stale-auth-1930.

## Challenge loop, iteration 2
- Deferred: on a Mac, tmuxBinPath() gives Homebrew's path only, so a Mac with tmux elsewhere fails this check. That is the product driver's own pick, so the check fails exactly where sign-in would; it is no worse than the old default.

## Challenge loop, iteration 3
- render-start-agent-3410's cause corrected on the list: a sandboxed Linux board refuses the systemd step before systemctl runs (SANDBOX_REFUSED). systemdStub is named as the next step.
- The changed checks say "job file", not "plist", and pass AGENT_WORKFORCE_TMUX_BIN to jobFor (all set it to /bin/echo), like render-model-change. The update-toast pointer bullet is marked reverted.

## Challenge loop, iteration 4
- The Mac arm's job file contents changed in iteration 3 (the tmux argument), so "unchanged by construction" no longer held. Measured instead: live-connect, render-made-before, render-model-change, render-personal-instr-4446, render-stale-auth-1930, render-switch-claude-5091 and render-start-agent-3410 all green on this Mac at 998b02318b. The Linux arm is measured by the PR's own browser-checks run, which selects these changed checks.

## Challenge loop, iteration 5
- Merge condition: probe run 47374203373 measured Linux before iterations 1 and 3 changed live-connect's tmux and the jobFor tmux argument. So before this PR is handed to Baron, its own browser-checks (ubuntu) job log must show each of the six names ran and passed (a `ran:` line per name, none in FAILED-LIST), not only a green job.
- The macOS job's tmux install stays: tools/test-browser-checks-workflow.sh pins it (#3973), and whether any listed check still needs a real tmux is not measured. Its comment no longer names live-connect, which is off the list.
