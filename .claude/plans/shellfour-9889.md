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
- `tools/lib/shell-parallel.sh`: `kosmos_shell_parallel_cmd <tool> [platform] [own home]` builds the shard command
  (the tool takes the platform LAST, after the "<i> <n>" the runner appends; own home gives each shard a folder of
  its own inside the cut shape's home); a live follower prints each command's start line when the caller asks.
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
| tools/test-shell-parallel-7100.sh | 43 arms pass after round 2; new: the wrapped call (tripwire), the command for linux, mac and no platform, three refusals |
| tools/test-cut-shape-6977.sh | all pass; W counts the parallel call's wrap |
| tools.node-platform-10135.test.js | 10 of 10; both literals pinned to the generator, the scope lines run for real with the switch each way |
| tools.shell-shard-4317.test.js | 26 of 26 |
| eight other tests that read test.yml | pass |
| tools/test-runner-scale-export-5727.sh | 3 FAILED here AND on the untouched main checkout (this Mac's load state): not this change |

Mutants, each run and red: the wrap removed from the parallel call (7100 tripwire and cut-shape W); the platform put
before the shard (two arms); the platform dropped from the command (tripwire). Not run: a platform accepted with one
at a time and no shard (tools.shell-shard-4317.test.js has that refusal).

Four linux shards cover the list: 75 + 81 + 83 + 78 = 317, the whole Linux share.

## Review round 1 (Opus, blind): NOT CONVERGED, two warnings, both fixed

1. A hung test would leave a log naming no command: at once, shard logs print only when all have ended, and under
   the cut's shape the runner's traps hold no shard pids. Fixed: KOSMOS_SHARDS_LIVE=1 (set by CI for this job) prints
   each command's start line as it happens. Arms: printed before any shard ends, once; off without the switch.
2. Four shards would share the ONE home the cut's shape exports, and tests that write there could race, which no
   cut does. Fixed: under the shape each shard gets shard-<i> inside that home. Arms: divided with and without a
   platform; untouched without the flag; none made up when no home is set.
3. Nits taken: a red shard's status through the shape is now tested by behaviour (it was a source grep only); the
   near-limit advice names the right knob for this job; "a failed scope" reworded to "a scope that wrote nothing"
   (a scope that fails after writing still gives the one job, and both shapes run everything); the log comment says
   KOSMOS_CI_SHELL_SHARDS routes nothing with the switch on.
4. Nit left: a LOCAL run with the switch and a platform now runs that platform's share where it was refused. It is
   an explicit ask and says the platform in every shard's line.

Mutants run after the fixes, each red: the home not divided (2 arms); live lines printed only at the end; live on
without the switch; the shape swallowing the status. tools/test-shell-parallel-7100.sh: 41 arms pass.

## Review round 2 (Sonnet, blind, whole branch): NOT CONVERGED, one blocker, two warnings

1. BLOCKER, fixed: the live switch was an exported variable, so every test the job runs inherited it, and
   tools/test-shell-parallel-7100.sh (which calls the same runner and compares its output) would go red ONLY with
   the repository variable on. run-tests.sh now reads it once and unsets it, and gives it to the runner as a plain
   shell variable on a line of its own. Arms: a shard's command does not see it; a source tripwire; the test file
   unsets it for a run by hand. Checked by running the file with the switch inherited: 43 arms pass.
2. WARNING, not a code change: tests that read the machine-wide process table or start fake cuts may see each other
   four at once on a fresh hosted runner. Local runs have done this since #7100, on our Macs only. This is exactly
   what the three measured runs must show; nothing here claims it.
3. WARNING, fixed: a comment said a shard's supervisor sees its runner gone under the cut's shape. It watches the
   shape's subshell, so a KILL of the main shell alone leaves the shards. Accepted (hosted runner only, which ends
   the job's processes) and the comment now says so.
4. Nits taken: the follower prints only the shard tool's own start line; the live arm no longer depends on a sleep
   (each stub shard waits to see its own live line); kosmos_shell_parallel_stop stops the follower.

Mutants after round 2, each red: follower prints only when stopped; any "start:" line counts; run-tests.sh does not
unset the switch; the library exports the switch.

## Review round 3 (Opus, blind, whole branch, head 0ee006c20b): CONVERGED

No blocker, no warning. The code is unchanged since this round; only this file was edited after it.

Nits, NOT taken, so the reviewed code is the code that converged. Each is a follow-up, listed for the pull request:
1. No arm for the follower being stopped by kosmos_shell_parallel_stop, nor for it ending when its parent goes.
   (Round 2's note above says the stop was "taken": the code was, a test for it was not.)
2. No test pins the workflow's KOSMOS_SHARDS_LIVE line or the one-job row's runner. Dropped, the job stays green and
   loses its live log.
3. A COST of the home per shard: four homes instead of one lowers the chance CI reproduces "test A leaves state in
   the home that breaks test B", which #6977 exists to catch. Two jobs already had two homes; now it is four.
4. cut-shape.sh still prints the parent home; each shard uses shard-<i> inside it.
5. The live log names where each of the four shards was, so a cut-off job has four candidates, not one.
6. Stale text with the switch on: shell-shard.js's "how many shell jobs" comment, the matrix comment's "in two
   shards", and the near-limit advice to raise the at-once count past the runner's four processors.
7. If a runner already exports AGENT_WORKFORCE_HOME, the shape keeps it and shard-<i> folders are left in it.
8. Time bounds four at once on a hosted Linux runner are unmeasured, the new arms' own limits included (5 s for the
   stand-in to show, 30 s for a live line). The three measured runs settle it.

Review: three blind rounds, one reviewer at a time, Opus, Sonnet, Opus; rounds 2 and 3 read the whole branch.

## Rebase onto main, 2026-12-09 (after #10342 merged): resolved by hand, review round 4

Main gained KOSMOS_CI_NO_MAC_SHELL (a cleared pull request leaves out `suite (shell macOS)`, `matrix(split, 'skip')`)
after this branch was cut, and both change the same matrix. Resolution: `matrix(split, macShell, shellAtOnce)`, the
new switch as the THIRD argument so every two-argument call keeps its meaning; the scope step decides macshell, then
shell, calls the generator with all three when split is on or macshell is skip, and counts the Linux shell rows for
the shape asked for (two shards, or one row with parallel "4"). Both scope-step tests gained the two switches together
and the two-literal include line. 42 of 42 in the three test files; a mutant of the one-job row count turned 2 red.

Round 4 (Opus, blind, the resolution and the whole branch): 0 blockers, 0 warnings, 1 nit. It ran the real scope
lines over 24 runs (push and pull request x split x macshell x shell switch) against the generator: 0 mismatches; and
every asked shape against every generated shape (64): written only on an exact match. Its mutant (skip ignoring the
third argument) turned 2 red.

Nit, NOT taken (follow-up): the 70% warning tells a reader to raise SHELL_AT_ONCE "and the literal in this matrix",
but not the `"parallel":"4"` pattern in scope's decide step. Missing it fails toward MORE jobs (the generated matrix is
refused, the full shape runs), and tools.node-platform-10135.test.js goes red, so it is not silent.
