# uizero-9811: the iPhone UI runner tries once more when xcodebuild starts no test (kosmos#9811)

## Why
2026-12-03, run 47143471724 ("ui tests (sample board) 2/2" on #9762): `FAIL ui-sample: 0 of 44 ran, 0 failed
(xcodebuild exited 70)`. xcodebuild gave up about 5 minutes into the job, before the first test. The job was red for
a pull request whose tests never ran, and a whole rerun cost build 82 about half an hour of a hosted Mac.

## What finished looks like
`ios/tools/ui-sample.sh`, when xcodebuild exits 70 with no test case started and no failed build, in the script's
first 10 minutes, deletes the simulator, makes a new one and runs once more in the same job. It says so in the job's
output, on the run as a warning, and on the final PASS or FAIL line. Nothing else is ever tried again, and never twice.

## Decisions
- Only the measured sign (exit 70). Rejected: any non-zero exit with no test started, which would also try again a
  failed build or a test bundle that will not load and call it a simulator problem.
- A 10 minute cut-off, counted from the script's start: 5 minutes of the job before the script, 10 here and a whole
  half of 35 is 50 of the job's 75. Rejected: 30 and 20 minutes, which a long half plus one hung test overruns.
- The first try's result is copied beside the failed result for CI. CI uploads it only from a red job; changing the
  workflow to upload on a green one too is left out of this change.
- Not limited: the simulator calls in the second try. A hang there holds the job to its limit, as the first boot
  already can. Weakest premise: a simulator service that just failed is more likely to hang.
- Not counted across runs: a pass on a second try is a warning and a note on the PASS line; `ui-flaky-count.sh` does
  not count it yet.

## Not proven
A real xcodebuild exit 70. The test's "no test started" log is invented lines, because the 12-03 job printed only its
summary. When the retry next fires it prints the log's last 12 lines, which can replace them.
