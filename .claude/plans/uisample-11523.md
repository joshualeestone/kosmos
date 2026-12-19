# uisample-11523: the first run's relaunch decision reads the log try by try (kosmos#11523)

## Finished looks like
Before any relaunch, a red test whose failed try carried no error line (a crash) is never relaunched or named APP DID NOT LAUNCH, even when another try killed after its launch-timeout line left an extra line that evens the totals.

## Change
- ios/tools/ui-sample.sh: the try-by-try awk that #11514 ran only after the relaunch mark is now one function, tries_carried_lines, run for every red test: from the mark when there is one, from the top of the log when there is not. The old totals comparison (error lines >= "failed" lines) is removed; it was the only other copy of the check. The header comment's short rewrap line is joined.
- ios.ui-sample-relaunch-10478.test.js: a new test for the no-mark case, with controls (a killed try beside a try that failed with its launch line is still relaunched and named).

## Not done
- Item 2 (with_limit's watchdog may kill a reused pid in a millisecond window) stays a note, as Ice Cream Kitty asked.

## Rejected
- Keeping the totals check alongside the try-by-try read: the two would drift (Ice Cream Kitty's tip), and the try-by-try read is strictly the finer test.

## Weakest premise
That a first run with no mark reads correctly from line 1: #9811's second try runs only when no test started, so the log above has no test lines of this test to misread. Built on launchhang2-11514 (PR #11524, unmerged); rebased onto main when it merges.

- Review 1: a second "failed" line with no "started" line between starts a try of its own, so one error line cannot cover two failures; a stop at the allowance followed by its own failed line stays one try (tested both ways).

## Measured
The new test passes; with the old totals check restored it fails (17/1). Relaunch, crashed, zero-ran and tally files: 39/39 together.
