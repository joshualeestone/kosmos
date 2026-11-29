# kosmos#9362: the twenty-writer beside-runs arm lost 2 of 300 lines on one CI run

## Finished looks like
The loss is explained, or the arm is shown to count wrongly. Failing that: the next failure names where each line was,
so it can be explained from the log rather than reproduced.

## Measured
- The failing run (PR #9344, job 141223017198, 04:12 UTC 11-29) tested the same tools/lib/cut-guard.sh and
  tools/test-cut-guard.sh as main (`git diff a9218989af 7003026d9e` on both files: empty), so it is current code.
- Not reproduced: the arm's scenario 100 times on ubuntu-latest (probe branch besidelose-9362-never-merge, run
  46224517427): 50 idle, 50 with two busy loops per CPU. 0 lines lost in either. Also 3 runs on this Mac: 0 lost.

## Cause: NOT found. What was ruled out, and how
- Not current-code drift: the failing run tested main's cut-guard files exactly.
- Not CPU load: 100 runs on ubuntu-latest, half with two busy loops per CPU, lost nothing.
- Not a failed fork: bash prints "fork: retry ... Resource temporarily unavailable" when one fails, and the failing
  job's log has no such line. And a failed fork does not return to the fallbacks at all: measured on bash 3.2 (this
  Mac) and 5.3 (ubuntu-latest, probe run on besidelose-9362-never-merge), bash retries for about 15 s and then ENDS the
  shell, so a writer that hit one would die with its later lines unwritten (no "caught", no line after it ran).
- Not #9310: it can only stop a break, never cause a wrong one.

## What was a real loss path, and is closed here (review 1)
A writer that gave up the lock wrote to the LOG itself, unlocked, when its mktemp failed and returned, or when its
`mv -n` into a pending name failed with the temp file still there (`cat "$out" >> "$f"`). A full disk or too many open
files does that (not a fork failure, see above). Such an append can land between a holder's trim reading the log and
its `mv -f "$tf" "$f"`, and the line is then in no file at all. Measured against main's lib with mktemp and mv made to
fail (shell functions): both append to the log while another holds the lock. It is not shown to be what happened on CI.

## The fix
- A writer without the lock never writes the log. A failed mktemp falls back to a pending-tmp name made with no fork
  (`${BASHPID:-$$}${RANDOM}${RANDOM}`, appended with >>, so two that met keep both lines), renamed into place as usual.
- A failed rename leaves the temp file where it is; the next lock holder folds a pending-tmp file past 60 s, and the
  reader now reads pending-tmp files too (review 2), so the line is seen meanwhile. Each holds one printf'd line, so a
  read during a write sees all of it or none. If no writer ever follows, it stays unfolded but still read.
- Arms: the reader sees a pending-tmp line (main's reader misses it, measured); a backdated pending-tmp line is folded
  by the next locked write.
- Two arms: mktemp failing, and mv failing, each with the lock held by a live pid: the log stays empty and the line is
  in a pending file (mktemp) or a pending-tmp file (mv). Both fail against main's lib.

## The arm itself (review 1)
The twenty-writer arm counts distinct writer ids (a line folded twice cannot hide one lost), and on a failure says how
many the reader would see (log, pending-tmp, pending and folding files, numeric epochs only), which ids are missing from
the log, which writers died (their exit status: a writer that died, by a failed fork or a kill, explains missing tail
lines without any lock fault), and every file left beside it (a dir with its pid).

## Still possible, not changed (review 1)
- A clock step forward of more than 300 s while a holder holds the lock makes the lock stale by its age ceiling, whatever
  the pid; a second holder can then race a trim. The lib names this as its stated limit.
- A holder whose pid write fails (`sh -c` cannot fork) holds a lock with no pid that nobody may break for 300 s, and its
  release removes nothing: later writers, the final fold included, go pending. Not a loss (the reader sees them), but
  the arm still goes red (its pass counts the log); its failure line now names the lock dir left behind, so that red
  reads as this case.
- #9310 can only stop a break, never cause a wrong one (every break needs a dead holder or the 300 s ceiling, judged
  twice under the break lock).

## Weakest premise
That the next red will be explained by its own failure line: the CI loss is unexplained, so this change closes one real
loss path and makes the next red say whether a writer died, a line is still pending, a lock was left standing, or a
live writer's line is gone from every file (that last one would be a lock fault still to find). The card waits for it
(needs-event).
