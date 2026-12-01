# cuthome-9636: CI runs the node suite in a cut's home on pull requests (kosmos#9636)

## Why
The 0.8.41 cut was lost to three node tests red only with AGENT_WORKFORCE_HOME set, which a cut's step 3 sets and
nothing before it did (CI's node shards, `yarn test`, `test:pre-pr`). A red there costs a whole cut (about two hours).
The full list of differences between a cut's suite run and CI's (14 rows) is on the card, comment 7324274515.

## What
- tools/run-tests.sh: KOSMOS_TEST_CUT_HOME=1 exports AGENT_WORKFORCE_HOME as one EMPTY folder beside the run's temp
  root (`<root>-cuthome`), as release.sh makes `$TMPDIR/kosmos-cut-home` beside it; a home already exported (a cut's
  own) is kept; any value but 0, 1 or empty is refused (2); the run's exit trap removes it; with no run root it refuses.
  Unlike KOSMOS_SHELL_CUT_ENV (#6977) it starts no stand-in cut, so it is safe on the self-hosted Mac and a laptop.
- .github/workflows/test.yml: on a PULL REQUEST all three node shards set it; main's own run stays plain (Splinter
  12-01: both arms on every merge, at no extra minutes; the plain arm must not live only on our Macs). The step's first
  line says which arm the job is, so a red names its arm.
- Main no longer reuses its pull request's verdict (kosmos#9526's tools/ci-tree-reuse.sh): that verdict is the
  cut-home arm, and a reuse would skip the only plain run. The script and its test stay; the test now pins that a
  push reuses nothing even when the decider would answer.
- tools/test-run-tests-cuthome-9636.sh: lifts the block from run-tests.sh and runs it (exported to a child, beside and
  not inside the root, empty, a cut's own kept, bad values refused), plus the trap, the refusal and the workflow wiring.
  Two mutants measured red (no `export`; no pull_request condition).

## Decided, rejected, weakest premise
- Decided: all three node shards on a PR, plain on main. Rejected: one shard (a third of the files), a nightly (late,
  and an extra run), a second full suite (double the cost).
- Cost accepted: main's tree reuse (#9526, measured 14 of 45 merges with an already-tested tree) is given up while the
  arms differ. It came back only if the reused run had run both arms.
- Weakest premise: that AGENT_WORKFORCE_HOME is the difference that matters most. Rows 2 to 5 (live cut process,
  claim cookie, run marker, release.sh as an ancestor) and 7 (the cut runs from a linked worktree) are not covered.
