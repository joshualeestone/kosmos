# paneleak-11715: status.paneaccount-8048.test.js leaves fake processes when a run is cut short (kosmos#11715)

## Problem
The test spawns launchers (node) whose child runs as /fake/bin/claude, /fake/bin/codex or /bin/sleep, each kept
alive by a setInterval. `test.after()` SIGKILLs both levels, so a clean run leaves nothing. But on 12-22 00:30 a
merge-pool run was cut short, `after()` never ran, and three launchers plus their three fake agents ran for ten
hours with parent 1. Fleet tools that count "claude" processes counted them.

## Change
- Each fake process is handed its parent's pid as an argument (`node -e src <pid>`, read as `process.argv[1]`), and
  every 300 ms checks that `process.ppid` still equals it; once it differs, the process exits. The pid is passed in,
  not read at start, so a parent that died before the first read cannot leave the check comparing against pid 1.
- The launcher, on seeing its parent gone, SIGKILLs its child and exits. The fake agent does the same check for the
  launcher, so it also exits when the launcher itself is killed outright.
- The launcher source moves into `launcherSrc(argv0, env)`, so a test can start one under a middle process.
- Two new tests, each with a control that the processes are alive before the kill:
  1. a middle process starts a launcher and is SIGKILLed (a killed test run): launcher and agent must be gone;
  2. a launcher is SIGKILLed directly: its agent must be gone.
  Each waits up to 10 s. Every pid is in `kids` before any assertion, so `after()` still cleans up on a failure;
  after the wait, pids proven dead are removed from `kids` (`forget`), so `after()` cannot SIGKILL a reused pid.
- Measured with mutants: with neither watch, test 1 fails; with only the agent's watch removed, test 2 fails and
  test 1 still passes.

## Rejected
- `detached: false` / process groups: a test runner killed with SIGKILL does not signal its group, so it does not cover the case seen.
- `unref()` on the launcher: it changes when the test process exits, not whether the launcher outlives it.
- Watching stdin close: the launcher's stdin is 'ignore', and changing stdio would change what the other tests read.

## Weakest premise
That a reparented process's `process.ppid` changes on macOS and Linux (it becomes 1, or a subreaper on Linux with
systemd --user). Under a subreaper it changes to the subreaper's pid, which still differs, so the watch still fires.
