# #9366: the UI test follower printed a line twice under load

Card: https://github.com/joshualeestone/kosmos/issues/9366 (from #9346, PR #9355).

## Cause
ui-sample.sh's drain stopped the follower with `kill`, then printed from the follower's saved count. A kill between
the follower printing a batch and saving its count made the drain print that batch again. #9355 accepted "can repeat a
few lines"; full-suite load on Mortals widened the window enough for the half-line test to see it once.

## Fix
The follower is stopped with a flag file (`$work/follow.stop`) and the drain waits for it: it finishes the look it is in
(print, then its count) before it exits, so the drain's count is true and no line comes twice. It checks the flag every
STEP (0.5 s) and looks every TICKS x STEP (10 x 0.5 = 5 s, as before); both are settable so the test runs fast. An early
exit still kills it from cleanup() (nothing drains after that, so nothing can repeat).

## Weakest premise
That the follower never blocks for long inside a look (grep and sed on the log), since the drain now waits for it. A
look reads the whole log once (about 0.1 s on tens of MB, measured in #9355's review), so the wait is bounded.

## Tests
ios.ui-sample-follow-9346.test.js: a new case ends the run while the follower is mid-print, on purpose, with a slowed
grep on the test's PATH, four times; each line must come out exactly once. Main's kill-based follower, run at the
test's speed, fails exactly that case (and only it); the fix passes all 6.

## Challenge loop ledger
### Round 1 (sonnet, 23:2x CST 11-28): no BLOCKER, no MAJOR, 3 MINOR. Checked: no duplicate or lost line (the drain reads the count only after the follower ends its look), a dead follower makes wait return at once, rc=$? still reads xcodebuild, an exit trap during the wait still kills the follower, the PATH shim only reaches the lifted blocks.
- M fixed: a flag that cannot be written (a full disk) would leave the drain waiting to the job's limit: it falls back to a kill.
- M fixed: the test only probably ended the run mid-print; the slow grep now leaves a mark and the run ends only once it is there (main's follower still fails exactly that case).
- M kept: a time-limit cancel kills the follower from cleanup and can orphan a grep for under a second (the job is ending; as before).
- Loop ends here: round 1 found nothing at BLOCKER or MAJOR.
