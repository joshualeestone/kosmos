# #9346: a UI test job that hangs to its time limit names the stuck test

Card: https://github.com/joshualeestone/kosmos/issues/9346 (from feedback triage 2026-11-28).

## Measured (main, from the code)
- ios/tools/ui-sample.sh runs xcodebuild with `> "$log" 2>&1` into its work folder, so the job's own output says nothing until xcodebuild ends; the per-test summary (FLAKY, STILLRED, TIMED OUT) is printed after. A job cancelled at its 75-minute limit never gets there.
- ios.yml uploads the result bundle `if: failure()`, and ui-sample.sh copies it only when it fails; a cancel is neither, so a cancelled job keeps only the built products.
- Only the UIKit run has a per-test limit (420 s); the lazy run has none.

## The call
Copy each `Test Case '-[KosmosUITests.Class test]' started|passed|failed|skipped` line to the job's output as it happens (a follower that looks every 5 s; whole lines only; its progress in a file so the drain after the run neither loses nor repeats a line). A cancelled job's output is kept, so its last "started" line names the stuck test.

Rejected for now: uploading a partial .xcresult on cancel (xcodebuild may not have written it out when the job is killed, so it is not a dependable record, and the streamed names already answer the card's question); a per-test limit on the lazy run (it changes which tests fail; a separate decision).

## Weakest premise
That the runner keeps the step's output up to the cancel. GitHub keeps a cancelled step's log, which is how today's hang showed "testing the shared build" and nothing after; measured only by that run.

## Tests
ios.ui-sample-follow-9346.test.js lifts the follower and the drain from the script and runs them on a growing log: every case line once and in order, nothing else, never half a line, and a hang's "started" printed WHILE the run goes on (a mutant with no follower fails that). The follower starts before xcodebuild and stops after rc is taken, and an early exit's cleanup stops it.

## Challenge loop ledger
### Round 1 (opus, 18:4x CST 11-28): no BLOCKER, no MAJOR, 5 MINOR. Measured in /bin/bash 3.2 with the script's own traps: kill stops the follower at once, it never runs cleanup, rc=$? still reads xcodebuild, a missing log is skipped, the lines reach tee live, and the pattern also matches retry and iteration suffixes.
- M fixed: the progress file was emptied before it was written, so a kill in that gap could make the drain skip the last lines (now a temp file and mv, and the drain defaults to 0); the comment now says lines can come just after the drain's; a kosmos#8993 comment line my edit had dropped is restored.
- M kept: wc -l and sed read the whole log each 5 s (about 0.1 s on tens of MB, acceptable); only the hang test proves a line comes before the run ends (the others still pin content and order).
- Loop ends here: round 1 found nothing at BLOCKER or MAJOR.
