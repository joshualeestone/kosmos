# paneleak-11715: status.paneaccount-8048.test.js leaves fake processes when a run is cut short (kosmos#11715)

## Problem
The test spawns launchers (node) whose child runs as /fake/bin/claude, /fake/bin/codex or /bin/sleep, each kept
alive by a setInterval. `test.after()` SIGKILLs both levels, so a clean run leaves nothing. But on 12-22 00:30 a
merge-pool run was cut short, `after()` never ran, and three launchers plus their three fake agents ran for ten
hours with parent 1. Fleet tools that count "claude" processes counted them.

## Change
- The fake agent's script watches `process.ppid` every 300 ms and exits once it changes (its launcher is gone).
- The launcher does the same: once its parent (the test process) is gone, it SIGKILLs its child and exits.
- The launcher source moves into `launcherSrc(argv0, env)`, so the new test can start one under a middle process.
- New test: a middle process starts a launcher, then the middle is SIGKILLed (standing in for a killed run). Both
  the launcher and its fake agent must be gone within 5 s. A control checks both are alive before the kill, and
  every pid is pushed to `kids`, so `after()` still cleans up if the assertion fails.

## Rejected
- `detached: false` / process groups: a test runner killed with SIGKILL does not signal its group, so it does not cover the case seen.
- `unref()` on the launcher: it changes when the test process exits, not whether the launcher outlives it.
- Watching stdin close: the launcher's stdin is 'ignore', and changing stdio would change what the other tests read.

## Weakest premise
That a reparented process's `process.ppid` changes on macOS and Linux (it becomes 1, or a subreaper on Linux with
systemd --user). Under a subreaper it changes to the subreaper's pid, which still differs, so the watch still fires.
Measured on macOS: the mutant (no watch) fails the new test; the fix passes.
