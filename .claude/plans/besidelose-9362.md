# kosmos#9362: the twenty-writer beside-runs arm lost 2 of 300 lines on one CI run

## Finished looks like
The loss is explained, or the arm is shown to count wrongly. Failing that: the next failure names where each line was,
so it can be explained from the log rather than reproduced.

## Measured
- The failing run (PR #9344, job 141223017198, 04:12 UTC 11-29) tested the same tools/lib/cut-guard.sh and
  tools/test-cut-guard.sh as main (`git diff a9218989af 7003026d9e` on both files: empty), so it is current code.
- Not reproduced: the arm's scenario 100 times on ubuntu-latest (probe branch besidelose-9362-never-merge, run
  46224517427): 50 idle, 50 with two busy loops per CPU. 0 lines lost in either. Also 3 runs on this Mac: 0 lost.

## Reasoned, not measured
- #9310 (a writer that backs off removes the empty break dir) cannot make a wrong break: every break still needs the
  holder's pid to be dead (or the lock over 300 s old), judged twice under the break lock. It can only make a break
  NOT happen. Not ruled out: that it makes break attempts more frequent, so some other window is reached more often.
- A missing lock dir reads as age 0 (`_kosmos_beside_mtime` falls back to now), the safe direction.
- Every write to the log is under the lock, or goes to a pending file the next lock holder folds in. The trim keeps
  the last 400 lines, which always covers all 300 writer lines. I found no path that drops a line.

## The call
The arm counted only the log, but the reader (`kosmos_beside_runs_since`) reads the log plus the pending and folding
files. So a line still pending is not lost to anyone, and the arm reported it as lost. The arm now also counts the
writer ids the reader sees, and on a failure it prints the ids missing from the log and every file left beside it, with
its line count. The pass condition is unchanged (all 300 in the log): a line left pending past the final fold is still
worth a red, but the red now says which kind it was.

## Rejected
- Counting the reader's view for the pass: it would hide a fold that never happened.
- Guessing a fix to the lock without a reproduction: a change to a path nothing shows failing.

## Weakest premise
That the next failure will come with these lines: it happened once in many runs. The card waits for it
(needs-event).
