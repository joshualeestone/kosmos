# flakyprs-10311: the iPhone flake counter reads pull request runs (kosmos#10311)

## Finished looks like
- `ios/tools/ui-flaky-count.sh [N] [job|all-ui] [all|prs|main] [every|latest]` reads the last N finished runs of ios.yml, main's and pull requests' together;
  a third word narrows it (`prs`, `main`).
- Every attempt of a run is read, each job that ran counted once; `latest` narrows it. `all-ui` reads the four UI jobs
  together (slice 2, the recount).
- Each FLAKY, STILLRED, RELAUNCHED and NOTE line is shown with its count and the number of different branches it was seen on.
- A test shows the control Splinter asked for: reading main alone does not see a FLAKY line that exists only in a pull
  request run; the default does.

## Decisions
- The default changes from main to all. The counter exists to find flaky tests and main no longer runs most UI jobs.
  Rejected: keeping main as the default behind a flag (the blind default is the defect).
- Finished runs only (`--status completed`): on a busy night the newest N are queued, with no log.
- Every attempt is read by default (slice 2; slice 1 read the latest only): a job that failed and was rerun green hid
  its failure. GitHub lists a carried job again under a new id with the same start time, so a job is counted once by its
  name and start time.
- Branches, not pull request numbers: the run list gives the branch for free.

## Weakest premise
That a branch count separates a flaky test from a broken pull request. One branch pushed many times reads as one.

## Measured live, 2026-12-06
`ui-flaky-count.sh 40 "uikit list (sample board) 2/2" prs`: 23 runs with a verdict, 4 red, FLAKY tests on up to 4
branches. The same call with `main` over 12 runs: 4 with a verdict.
