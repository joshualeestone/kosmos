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
- .github/workflows/test.yml: all three node shards set it, on pull requests AND on main (Splinter 12-01, second
  call). So main can still reuse its pull request's verdict (#9526): both ran the same arm. The step's first line says
  which arm the job is, so a red names its arm (job names unchanged: required checks match on them).
- The plain arm (AGENT_WORKFORCE_HOME unset) runs in developers' own `yarn test` and `test:pre-pr`, and is meant to
  run once a day in a nightly on main's tip (not in this branch; no nightly runs the node suite today).
- tools/test-run-tests-cuthome-9636.sh: lifts the block from run-tests.sh and runs it (exported to a child, beside and
  not inside the root, empty, a cut's own kept, bad values refused), plus the trap, the refusal and the workflow wiring.
  Mutants measured red: no `export`; and (on the first version) a changed workflow condition.

## Decided, rejected, weakest premise
- Decided: all three node shards in a cut's home, on PRs and main. Rejected: one shard (a third of the files), a
  second full suite (double the cost), and my first version, plain on main, which made main's reuse (#9526, 14 of 45
  merges on 11-30 had an already-tested tree) impossible, on a day two runners are the bottleneck.
- The plain arm then waits for a nightly: a fault red only without the variable can reach main and is seen within a
  day (or at once in a developer's local run, which is plain).
- Review 1 W1: three shards are three homes where a cut has one for the whole suite (and the shell part), so a test that
  leaves state in the home for a later test in another shard is red in a cut and not here. The 0.8.41 three each fail
  alone (measured with --only). Not fixed: one home across shards needs one run, which is what the shards undo.
- Review 1 W2: the plain arm on macOS lives in nightly-plain.yml (branch nightlyplain-9636, pushed 12-01); it should
  merge with or before this one. Only linux.yml runs the node part plain in CI today.
- Weakest premise: that AGENT_WORKFORCE_HOME is the difference that matters most. Rows 2 to 5 (live cut process,
  claim cookie, run marker, release.sh as an ancestor) and 7 (the cut runs from a linked worktree) are not covered.

## Review round 3 (opus, 2026-12-01 14:50): no blocker
- nit, fixed: the arm line printed "plain" for the shell shards, which run in a cut's shape; now three cases, and the
  wiring check requires all three before the suite starts (control: removing the shell line goes red).
- nit, fixed: run() in the branch test now unsets KOSMOS_TEST_CUT_HOME too, so the unset CONTROL means unset even when
  the caller exported it (measured: it went red with KOSMOS_TEST_CUT_HOME=1 before, green after).
- nit, accepted: the exit trap's second leak_process_stop_root costs one more ps pass at teardown. Correct either way;
  revisit only if the #4317 timing warning fires.

## Review round 4 (opus, 2026-12-01 15:04): converged, nits only
- fixed: test.yml's comment no longer names the branch nightlyplain-9636 (gone after merge); it names nightly-plain.yml.
- accepted: the `*)` arm in run-tests.sh's cut-home block is unreachable after the early value check; harmless.
