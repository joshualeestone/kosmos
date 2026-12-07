---
pre_challenge: true
method: challenge-loop
branch: shellfour-9889
diff_hash: 307e7267ae0c868f8bc9f239b0cb1aedf046900c5078f923d310783fb7749fc0
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T10:23:54Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

Blind rounds, one reviewer at a time, alternating models; the last round converged. pre-pr passed on the rebased head. The findings and what was done about each, as recorded in .claude/plans/shellfour-9889.md:

### Review round 1 (Opus, blind): NOT CONVERGED, two warnings, both fixed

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

### Review round 2 (Sonnet, blind, whole branch): NOT CONVERGED, one blocker, two warnings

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

### Review round 3 (Opus, blind, whole branch, head 0ee006c20b): CONVERGED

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
