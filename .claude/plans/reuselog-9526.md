# reuselog-9526: a failed log read in the main-reuse check names itself (kosmos#9526)

**Measured.** The first main push read after #9544 (run 46619413591, 4e8be8be89, 12-01) declined reuse with "run
46582177493's log does not say one base it merged". The PR run's scope log does say it ("Merge 646fbd1727... into
40a51aadad..."), and the same script on this Mac, against the same main sha, gets past that step and declines with the
right reason ("tested another tree (main moved since)"). So inside the runner the job-log read failed, and the script
sent gh's error to /dev/null, so a failed read and a log without the line read the same.

**The change.** tools/ci-tree-reuse.sh reads the scope log first, then parses it. A failed read says "could not read run
N's scope log (job J): <gh's first error line>"; an empty one says it came back empty. Both still print nothing, so the
suite runs. The parse and every later rule are unchanged. Two arms in tools/test-ci-tree-reuse-9526.sh (the stub now
prints an error on a refused call), both red against main's script.

**Rejected.** Guessing the runner-side cause and changing permissions or the fetch now: one reading does not say what
failed, and this change is what lets the next reading say it.

**Weakest premise.** That the read failed rather than returned a log in another shape. The empty-log arm covers an
empty answer; a non-empty answer without the line still reads "does not say one base", as before.
