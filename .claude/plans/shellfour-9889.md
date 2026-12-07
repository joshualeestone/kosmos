# shellfour-9889: the Linux shell commands as one CI job, four shards at once

Card: kosmos#9889 (hosted limit of 40 jobs at once; pool minutes are what count).

## Why

- A head's Linux shell commands run as two jobs, each one command at a time: 1,440 s and 1,185 s, 48.1 pool minutes
  of a head's 143, and shard 1 of 2 sets the head's wall clock (27.4 min).
- Two tests are 44 percent of that (the staging agent check 706 s, the queued-heavy test 442 s) and both mostly wait.
- tools/lib/shell-parallel.sh (#7100) already runs test:shell as n shards at once on one computer; it has been the
  default for a plain local run since 2026-10-25 (603 to 682 s against 2,209 to 2,594 s one at a time, 290 of 290
  green each time, written in that file). CI was the one place set to one at a time.

## What changes

- `tools/run-tests.sh`: the at-once switch (KOSMOS_SHELL_PARALLEL of 2 to 8) now combines with
  - a platform share (KOSMOS_SHELL_PLATFORM): every shard run at once takes that platform's share;
  - the cut's shape (KOSMOS_SHELL_CUT_ENV=1): the shape goes round the WHOLE parallel run, one stand-in cut and one
    AGENT_WORKFORCE_HOME, never round a shard.
  It still refuses KOSMOS_SHELL_SHARD with the switch, and a platform with neither a shard nor the switch.
- `tools/lib/shell-parallel.sh`: `kosmos_shell_parallel_cmd <tool> [platform]` builds the shard command (the tool
  takes the platform LAST, after the "<i> <n>" the runner appends).
- `tools/ci-suite-matrix.js`: `matrix(split, shell)`; with shell `on` the two Linux shell rows become one row with no
  shard and `parallel: "4"`.
- `.github/workflows/test.yml`: repository variable `KOSMOS_CI_SHELL_AT_ONCE`. Exactly `on`: scope writes
  `shell_at_once=on` and the suite takes the one-job shape (a second literal, or the generator's when the node split
  is on too). Anything else, unset included, or a failed scope: the two jobs, as today. THAT IS THE OFF SWITCH.
  Merging this changes nothing until the variable is set.

## Why the two refusals existed (read before lifting them)

- Cut shape with the switch: "its wrapper is a shell function that a shard (started through exec) cannot run", and
  the shape is one stand-in for one shell part. Both still hold: the wrap is now round the one call that starts all
  the shards, which the shell runs as a function.
- Platform only with a shard (#6791): the platform was introduced as a shard's argument; nothing argued against it
  with the switch, the tool simply takes it in another position.

## Decisions (mine, reversible in a commit)

- Opt-in (`on`), not opt-out: the house pattern (KOSMOS_CI_NODE_SPLIT), and a pull request run uses its own
  workflow file, so setting the variable moves only branches that hold this change. Rejected: default on with an
  `off` value (a merge would change every head at once, before three measured runs).
- On a push to main too, unlike the node split: no test moves to another platform, so main loses no coverage.
- Four, the number #7100 measured. A hosted Linux runner has 4 processors. Weakest premise: that tests with time
  bounds stay true four at once THERE; measured only on our Macs. The pull request must show it.
- The job is named "suite (shell linux, 4 at once)". The ruleset requires only `test`, `windows`, `scope`
  (read from the ruleset), and tools/ci-tree-reuse.sh counts "suite (" jobs without naming shell ones.
- Not done: the macOS shell job four at once (811 s); the shard split by measured time (moot if this is taken).

## What the pull request must show (Splinter, 02:24 CST)

1. Three full runs with ZERO new reds against the one-at-a-time list.
2. The two heaviest tests' times under four at once.
3. The suite's leak guards still judged.
4. The off switch works (variable unset: two jobs).
Known going in: tools/test-cut-parallel-region.sh goes red by itself on a loaded machine (fixed on another branch,
not on main); if it reds here, that is why, and that fix lands first.
No pull request until #10326 is on main.

## Tests

| file | result |
|---|---|
| tools/test-shell-parallel-7100.sh | 33 arms pass; new: the wrapped call (tripwire), the command for linux, mac and no platform, three refusals |
| tools/test-cut-shape-6977.sh | all pass; W counts the parallel call's wrap |
| tools.node-platform-10135.test.js | 10 of 10; both literals pinned to the generator, the scope lines run for real with the switch each way |
| tools.shell-shard-4317.test.js | 26 of 26 |
| eight other tests that read test.yml | pass |
| tools/test-runner-scale-export-5727.sh | 3 FAILED here AND on the untouched main checkout (this Mac's load state): not this change |

Mutants, each run and red: the wrap removed from the parallel call (7100 tripwire and cut-shape W); the platform put
before the shard (two arms); the platform dropped from the command (tripwire). Not run: a platform accepted with one
at a time and no shard (tools.shell-shard-4317.test.js has that refusal).

Four linux shards cover the list: 75 + 81 + 83 + 78 = 317, the whole Linux share.
