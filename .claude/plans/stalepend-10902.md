# stalepend-10902: name a check GitHub left "pending" after its job finished

Card: kosmos#10902. Asked by Splinter 12-11 21:56; design agreed by Baron (the merge pool's owner) 21:58.

## Problem

On 12-11 the merge pool held PR #10884 for about 3 hours. `gh pr checks` read job 150404917042 as pending; GitHub's
own record says that job is `in_progress` with conclusion `success` and a `completed_at`, and its run 48898751856 is
`completed`. The pool rightly never merges past pending, but it said nothing, so a check that will never finish looked
the same as a slow one. A person noticed by hand; an empty commit got a fresh run.

## Decision

A report-only repo tool, `tools/stale-pending-check.sh <pr>` (logic in `tools/stale-pending-check.js`), that the pool
calls on its waiting branch. Baron wires the pool himself (his script, outside the repo).

- Stale = a pending check whose Actions job GitHub says finished: the job is `completed`, or has a conclusion or a
  completed_at, or its run is `completed`. Stale since the job's completed_at, else the run's updated_at (the run is
  read whenever the job has no completed_at). Named once 15 minutes stale (`--min-minutes`). A start time is never the
  clock: a long job that is only now being finalised would read as stale for its whole run. A stale job with no time
  at all is named at once.
- Each gh call has a 60 s timeout and one invocation a 2 minute budget, so a hung or slow gh cannot hang the pool;
  a read cut off by either is a failed read. Checks that share a run read it once.
- Only exit 0 means no stale check. Any exit other than 0 or 3 (64, a crash, node missing) means it could not tell;
  the wrapper exits 2 when node is not on PATH.
- Control characters in a check name or link are replaced, so the output lines cannot be broken or forged.
- Never treats a job as passed, never re-runs, never merges.
- A queued or running job with none of those signs is a real wait and is left alone (tonight's macOS waits).
- A job link must be `https://github.com/<owner>/<repo>/actions/runs/<run>/job/<job>`. A pending check whose link is not
  (an outside check), or names another repository (compared without case), is not judged, and is named on stderr as
  not judged.
- Minutes stale never go below 0, so a local clock a little behind GitHub cannot hide a job.
- API cost, for Baron's wiring: about 1 + one per pending Actions job + one per run of a job with no completed_at
  (each run once), on the shared token. Call it after a check has been pending a while (15 minutes, the same floor),
  not on every poll. Reading runs first and only then their jobs would be cheaper but would miss the shape where the
  job has a conclusion and the run is still going, so it is not done.
- A run read that fails is a failed read (exit 2), even when the job alone shows it finished: with no run there is no
  clock, and naming it at once would false-alarm on a job that is only now finishing. The pool asks again next pass.
- Exit codes (Baron's ask): 0 none, 3 stale named, 2 could not read, 64 usage. A failed gh call is never 0. A stale
  finding wins over a read failure on another check, and the failure is still said on stderr.
- Output (Baron's ask): `STALE<TAB>check name<TAB>job link<TAB>minutes` per stale check.

Rejected: re-running the job automatically (a re-run reuses the old merge ref, see /fresh-ci; and the pool must stay
report-only); putting the detection inside merge-pool.sh (not in a repo, so untested and unreviewed).

## Weakest premise

One instance. The rule is read from that one job's fields; a stale job of another shape (no conclusion, no
completed_at, its run never completed either) is not caught.

## Tests

`tools.stale-pending-check-10902.test.js`: the real 12-11 job and run as fixture; queued and running jobs left alone;
the 15-minute edge for each clock; every read failure is exit 2; the .sh wrapper end to end with a stub gh, on a PATH
with no real gh and no GitHub token. Each rule was mutated by hand during review and the tests went red (recorded in
the proof file). Live on 12-11: #10898's queued macOS job read 0, a nonexistent PR read 2, and the real job
classified stale (220 minutes).

Not done: a `bash -n` line for the wrapper in package.json `test:shell`. The merge pool holds any PR that changes
`test:shell` while its freeze is on, and the node test runs the wrapper end to end.
