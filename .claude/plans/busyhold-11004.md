# busyhold-11004: the A11yFocus "still settling" control holds the list busy until its report

## Finished looks like
A11yFocusUITests.testControlWithTimedReadsAloneAListStillSettlingLeavesTheReaderHigherUp cannot read "at end true" because
the runner stalled past its 6 s busy window: the sample list reads as moving from the "back" scroll until the report is
taken. A run on time behaves exactly as before. The PR's own iPhone UI jobs (hosted Macs) pass.

## Cause (from run 49099318936, job "uikit list (sample board) 2/2", PR #10985)
The control failed twice with "at end true ... newest shown true" on a runner where four other UI tests also failed once.
KOSMOS_SAMPLE_A11YFOCUS_BUSY=6 makes moving() true until a deadline 6 s after the scroll. With NOSETTLENEWEST on, the only
writers that can set atEnd in this flow are the timed rereads (rereadEnd, skipped while moving()) and hold() (only when
!moving()). Overdue asyncAfter blocks run in deadline order, so on a main thread stalled past 6 s those reads ran after the
deadline, found the list at rest, and set atEnd. The test file's own comment names this risk ("a read run late by a stalled
main thread would otherwise land after the list reads at rest").

## Change (DEBUG sample code only)
- ChatList.Coordinator.debugBusyToReport: set with debugBusyUntil in the "back" sample when BUSY is given; moving() is true
  while it is set; the report closure clears it (defer) after composing the report.
- Rejected: a longer BUSY (any fixed number loses to a longer stall); skipping the control on a late run (it would hide the
  control's purpose behind a timing branch, and ask 1 offers the hold first).

## Weakest premise
That the late rereads (or hold) are what set atEnd in the red run. The log shows the outcome, not which writer. I read every
atEnd writer (ChatList.swift): the others need a person's scroll (isTracking/isDragging/fingerless), a scroll end, a jump
(toNewest), or the focus-time read, which runs before the scroll down while the list is still higher up. If it recurs, the
report label would still show it, and the writer would need tracing.

The fix arm (testGoingBackToTheNewestOnAListStillSettling...) is unchanged on time and does not depend on moving(): its
settleNewest passes by newestShown(), "moving or not".

## Ask 2 (policy until this lands)
A red of only this test on a PR that does not touch ios/Kosmos/Chat* or the focus code gets a fresh run, not a code hunt.

## Verify
- No simulator or xcodebuild on this Mac: the change is checked by the PR's own iPhone UI jobs on hosted Macs.

## Review round 1 (sonnet, blind): 0 BLOCKERs, 1 WARNING (residual, not a defect of the change), 2 NITs
- Confirmed: rereadEnd and hold() (via laidOut) are the only atEnd writers gated by moving(); settleNewest returns at once
  under NOSETTLENEWEST; the flag suppresses both until the report; all new code is inside DEBUG; on time nothing changes;
  the sibling (fix on) reaches atEnd through newestShown(), which ignores moving(); overdue block order does not matter.
- [WARNING] other atEnd writers are not gated by moving() (the focus-time read, scrolled(), scrollViewDidScroll for a
  finger or fingerless scroll). The reviewer traced each and found none reachable on a stall in "back". LEFT: it is the
  weakest premise above, already named; if the red recurs, the next step is a DEBUG trace naming the writer that fired.
- [NIT] defer is skipped if the coordinator is gone (harmless: the object is dead). [NIT] on a stall the control is now
  immune to timing by construction, which is the intended trade-off.
