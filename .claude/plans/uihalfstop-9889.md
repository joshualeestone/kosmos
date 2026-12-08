# uihalfstop-9889: an iPhone UI half stops at once when its pull request run has already failed

Card: kosmos#9889, fix 4 in PigeonPete's ranked list (2026-12-06 20:58 CST), the ios.yml half. Pete has the test.yml half.
Assigned by Splinter 21:08 CST 12-06.

## Finished looks like

On a pull request run of ios.yml, a ui or uikit half that starts after another job of the same run attempt has failed
ends within seconds, failed, with an annotation saying it did not test; it holds no hosted Mac for its usual 35 minutes.
A push to main runs both halves exactly as before. A half whose run has no failed job runs exactly as before.

## Why

Pete's measurement: 218 hosted Mac-minutes (11%) on 12-06 went to jobs that started after another job of the same run
attempt had failed; 164 of them were iPhone UI halves.

## The call

- One first step in each of the two matrix jobs (`ui`, `uikit`): ask `GET /actions/runs/{id}/attempts/{n}/jobs` for
  jobs with conclusion `failure`, other than `route`, that completed in this attempt (see "Not covered"). If any, write `stopped=true` to the step output, print an `::error::` naming them, and
  exit 1. The remaining steps are skipped by GitHub's default; the result-bundle upload is skipped when stopped.
- It ends FAILED, not green. Rejected: ending green with a notice. "Re-run failed jobs" re-runs only failed jobs, so a
  green stopped half would never be re-run and a merge could be decided without its tests; the `tested` record job would
  also count it as passed.
- Pull requests only. A push to main always runs both halves, because ios/tools/ui-flaky-count.sh reads only main's
  runs (`gh run list --branch main`): Pete's stated cost (the flake counter loses the second half's result on a red
  run) does not arise. One edge: a fork's pull request whose branch is named `main` also matches `--branch main`, so a
  half stopped there would read to the counter as a run with no verdict. Rare; named, not fixed.
- If the jobs cannot be read (API error, permissions), the half runs as before: the fail-safe is to test.
- Job permissions: `contents: read` plus `actions: read`, on these two jobs only.
- Attempts: the attempt listing shows each re-run job with its NEW state (measured on run 47611554106 attempts 1 to 4),
  so a job that failed in an earlier attempt does not stop a half in "Re-run failed jobs".

## Not covered

- A job that fails after this half has started does not stop it (would need cancelling a running job; not attempted).
- The half still waits in the hosted Mac queue for its turn; it then holds a Mac for seconds, not 35 minutes.
- A failed sibling half counts. That is the saving itself (164 of Pete's 218 minutes were UI halves after the other
  half failed), and its cost: when both halves would fail for different reasons, one attempt shows only the first
  half's failures, and the second half's own reds show after "Re-run failed jobs" (which re-runs both). Rejected:
  counting only build, uibuild and logic failures, which would keep almost none of the saving.
- `per_page=100`, one page: an ios run has about ten jobs. A failure past the first page would be missed, so the half
  runs (the safe direction).
- A job stopped at its time limit reads `cancelled`, not `failure`, so it does not stop the halves (the safe direction).
- Each API call has a 60 s limit; a call that hangs runs the half. macOS has no `timeout`, and `gh` is a Go program,
  which ignores SIGALRM (measured: `perl -e 'alarm 1; exec gh ...'` answered after 4 s), so perl runs gh as a child
  and on the alarm sends it TERM, then KILL after 2 s, and exits 124. The test's stand-in ignores SIGALRM too (and one
  case TERM), and fails against the alarm-only wrapper. Not a step `timeout-minutes`: a timed-out step fails, which
  would mark the half NOT TESTED instead of running it.
- `route` failing does not count: build and the halves still run by design when it fails (ios.yml's route comment and
  tools/test-ci-ios-treeskip-9889.sh), so it says nothing about the iPhone code.
- A half re-run on its own: a job this attempt did not re-run is listed with its earlier conclusion and earlier
  `completed_at` (measured, run 47611554106 attempt 4), so only failures that completed at or after this attempt's
  `run_started_at` count.

## Weakest premise

That the Actions API keeps listing jobs as measured on run 47611554106 attempts 1 to 4: a re-run job with its new state,
a job the attempt did not re-run with its earlier `completed_at`. The tests use a hand-built list, so nothing in CI
would notice a change. If the API ever listed an earlier failure with a time inside the new attempt, a re-run would
stop its own halves: a wasted re-run, never a lost test (the half ends failed, never green). Watch the first
"Re-run failed jobs" after merge: a half that says NOT TESTED naming only jobs from an earlier attempt is this.

Also: that `gh` is on the hosted macOS image and the job token with `actions: read` can read the attempt's job list on a fork's
pull request. If not, the step falls back to running the half, so the cost is lost saving, never a lost test.

## Tests

ios.ui-halfstop-9889.test.js: static checks (first step, pull-request-only, permissions, upload guard, identical in both
jobs) and the step's own `run:` block executed with a stand-in gh that answers through the step's --jq filter: a failed
job stops it, running/queued/cancelled/skipped jobs do not, an unreadable list runs. Perturbed red (the empty check inverted).
