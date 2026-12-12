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

- Stale = a pending check whose Actions job is not `completed` but has a conclusion or a completed_at, or whose run is
  `completed`. Stale since the job's completed_at, else the run's updated_at. Named once 15 minutes stale
  (`--min-minutes`).
- Never treats a job as passed, never re-runs, never merges.
- A queued or running job with none of those signs is a real wait and is left alone (tonight's macOS waits).
- A pending check that is not an Actions job (an outside check) is not judged.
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
the 15-minute edge; every read failure is exit 2; the .sh wrapper end to end with a stub gh. Mutations of each rule go
red. Live: #10898's queued macOS job reads 0, a nonexistent PR reads 2, and the real job classifies stale.
