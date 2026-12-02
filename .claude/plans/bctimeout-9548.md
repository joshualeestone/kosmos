# bctimeout-9548: the PR browser-checks job may run 150 minutes, not 120

## Why

PR #9548 (#9539) changes web/index.html and docs/browser-checks/fixtures/agent-card.json, which most page checks
load, so tools/bc-pr-select.js selected 338 checks on top of the 60-check allowlist. Run 46581951378 was cut by the
job's 120-minute limit ("The job has exceeded the maximum execution time of 2h0m0s") with 330 scripts started,
about 15,300 PASS and 0 FAIL, about 21 s a script, 36 left: about 13 more minutes. A cut-off run gives the PR no verdict.
The same limit cut two other PR runs (46548727778 textsize-9468, 45250620932 signback-8938).

Baron Draxum asked for this raise as its own PR (m7891, 2026-12-01 04:00): a re-run keeps the old workflow, so only
a new commit on #9548 after this merges gains from it.

## Done when

The `browser-checks` job in .github/workflows/browser-checks.yml has `timeout-minutes: 150` and its comment states the
measurement behind it. No test pins this job's limit (tools/test-browser-checks-workflow.sh checks only the full job's
step against its job limit); it still passes, which shows only that the file still parses as it expects.

## Rejected

- A larger value (180+): 150 covers the measured case with headroom; a selection near the whole layer is the
  nightly full step's job, which has its own longer limit.
- Splitting the job into shards: larger change, more runner minutes per PR while runners are scarce.
- Narrowing the selector for fixture changes: a real coverage change, its own card if wanted.

## Not in this change

iOS `ui tests (sample board)` (ios.yml, 75 min) also hit its limit on main twice (46361567371 on 11-30,
45758876979 on 11-26); reported to Baron, not changed here.
