# nightlyplain-9636: the node suite's plain arm, nightly on main (kosmos#9636)

## Why
cuthome-9636 runs every node shard of every pull request and of main in a cut's home (AGENT_WORKFORCE_HOME set), so
main can still reuse its pull request's verdict (#9526). The plain arm (AGENT_WORKFORCE_HOME unset, as a developer's
shell) then runs nowhere in CI. Splinter 12-01: once a day on main's tip, off-peak, on the self-hosted Mac, its red
filed like any nightly red.

## What
- .github/workflows/nightly-plain.yml: 09:00 UTC (03:00 CST) and workflow_dispatch. One job, the whole node part
  (KOSMOS_TEST_PART=node, no shard; about 17 runner-minutes on the self-hosted Mac), KOSMOS_TEST_CUT_HOME=0 and
  AGENT_WORKFORCE_HOME unset, routed by KOSMOS_CI_RUNNER as test.yml routes main. Its red test files go to the card.
- Its card job is browser-checks-full.yml's, copied with five things changed (the job it needs, the label
  nightly-node-plain-red, the title, the reports' opening words, the card's advice).
- tools/test-nightly-plain-9636.sh: the card jobs are equal but for those changes (a fix to one not made to the other
  is red); the wiring (schedule, plain arm, unset before the suite, pipefail, card only on schedule); the red-file step
  run on a node-summary-shaped log, with a green control. Two mutants measured red (one changed word in the copy; the
  arm set to 1).

## Decided, rejected, weakest premise
- Decided: a copy of the card job, held equal by a test. Rejected: lifting it into one shared script now, which means
  reworking the 542-line test that runs browser-checks-full's step by its YAML position; a later card can do that.
- Weakest premise: that a test red only WITHOUT the cut's home is rare enough for a day's delay. The cut runs in a cut's
  home, so such a test never costs a cut; it costs a developer a confusing local red.

## Review 1 (sonnet, 12-01 14:43): no blocker
- W concurrency: a dispatch and the night are separate lanes (as browser-checks-full's are, on purpose), so they can
  overlap on one Mac; run-tests.sh's queue serializes them and a dispatch never touches the card. Kept.
- NITs kept: "Red checks" are files, so a second red test in an already-red file is not NEW (inherited from
  browser-checks-full); the extractor test has no indented-line control (node prints it flush-left, measured); with
  the self-hosted runner offline the job waits QUEUED, up to GitHub's 24 hours (timeout-minutes counts only from the
  job's start), then fails with nothing captured; a second night pends behind it in the concurrency group and a third
  replaces that one, so one night is lost without a card (review 3 corrected the earlier "60-minute" here).

## Review round 2 (opus, 2026-12-01 14:50): one should-fix, fixed
- With KOSMOS_CI_RUNNER off, the job fell back to macos-latest, where one unsharded node part was cut at 45 minutes
  (#9526), so every night would end cancelled and the card would read "not green, none captured". Now the job runs
  only on the self-hosted Mac (job-level if on the switch) and the card job skips a skipped night; that `if` is one
  more named substitution in the held-equal test. Rejected: sharding the nightly like test.yml (three jobs and a
  joined result for a run that exists for the self-hosted Mac). Weakest premise: with the switch off the plain arm
  runs nowhere in CI, visible only as a skipped run in the Actions list.

## Review round 3 (opus, 2026-12-01 15:04): converged, nits only
- the 60-minute wording above corrected (queued jobs wait up to 24 h). Code unchanged.
