# uisample-11523: the first run's relaunch decision reads the log try by try (kosmos#11523)

## Finished looks like
Before any relaunch, a red test whose failed try carried no error line (a crash) is never relaunched or named APP DID NOT LAUNCH, even when another try killed after its launch-timeout line left an extra line that evens the totals.

## Change
- ios/tools/ui-sample.sh: the try-by-try awk that #11514 ran only after the relaunch mark is now one function, tries_carried_lines, run for every red test: from the mark when there is one, from the top of the log when there is not. The old totals comparison (error lines >= "failed" lines) is removed; it was the only other copy of the check. One word of the header comment moves up a line.
- ios.ui-sample-relaunch-10478.test.js: a new test for the no-mark case, with controls (a killed try beside a try that failed with its launch line is still relaunched and named).

## Not done
- Item 2 (with_limit's watchdog may kill a reused pid in a millisecond window) stays a note, as Ice Cream Kitty asked.

## Rejected
- Keeping the totals check alongside the try-by-try read: the two would drift (Ice Cream Kitty's tip), and the try-by-try read is strictly the finer test.

## Weakest premise
That a first run with no mark reads correctly from line 1: #9811's second try runs only when no test started, so the log above has no test lines of this test to misread. Built on launchhang2-11514 (PR #11524); rebased onto main a824f3b173 after #11524 merged (12-19 17:38), the same change byte for byte. Second premise (removed in review 3): the read no longer depends on whether a try's error line comes before or after its "failed" line. With no "started" lines, a try ends at a second "failed" line, or at an error line after the try already failed and carried one.

## Review notes
- Review 1 and 2: a try ends at its own "failed" line (xcodebuild prints each try's error line before it), or at the next "started" for a try killed with no result. So with no "started" lines one error line cannot cover two failures, while a launch timeout and its retry's assertion line still count as two tries that each carried a line, and a stop at the allowance followed by its failed line stays one try. All three pinned by tests.

## Measured
The new test passes; with the old totals check restored it fails (17/1). Relaunch, crashed, zero-ran and tally files: 39/39 together.

## The ordering premise, checked 12-19 (rebased review)
A reviewer asked for a real log showing an error line before its "failed" line. None of the hosted runs keep one: the 12-13 run 49083655211's job log echoes only ui-sample's "Test Case ... started/failed/passed" lines (0 error lines), and its result bundle holds a structured action log, not xcodebuild's text output. So the premise stays reasoned, not measured: XCTest prints an issue's error line when the issue is recorded, which is before the test case reports "failed". Review 3 then removed the dependence on it (below).
- Review 3: the order premise was dropped rather than relied on. A try now ends at the next "started", at a second "failed", or at an error line after the try already failed and carried one, so started/failed/error counts the same as started/error/failed (pinned by the lineAfter arm). The refusal prints one line naming the test, only when the try-by-try read itself refused (exit 1), not when awk could not read the log.
- Review 4: a reviewer traced failed(crash), launch line, failed (no "started" lines) as relaunched; the test (crashThenLaunch) measured it refused: the second "failed" ends the first try as covered and leaves the second with no line. It is pinned as refused.
- Review 5: the allowance line now ends a try that already failed and carried a line, the same as an error line, so a launch timeout then a stop at the allowance reads as two covered tries with or without "started" lines (pinned by stopThenFailedNoStarts). The from-the-top premise above stays reasoned: no test builds a #9811-retried log whose first part was killed mid-test; a killed try has no result line and so cannot be counted as failed by this rule.
- Review 6: the comments no longer say a try stopped at its allowance counts as failed (only a "failed" line does; the allowance line counts as a carried line). The second tries_carried_lines call inside launch_only stays: the FAIL summary calls launch_only alone, and only the relaunch decision prints the refusal line.
- Review 7: with no "started" lines the read cannot know which try an error line belongs to, so some shapes (a crash, then a launch line, a failed line and an assertion line) are read as covered tries and relaunched. That is decided, not missed: xcodebuild prints a "started" line before every try (each of the 12-13 run's tries has one), and with "started" lines every try has a clear start and none of these shapes can arise. The no-starts arms pin today's answers so a change to them is seen.
