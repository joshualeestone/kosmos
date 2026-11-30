# dueios-9436: the iPhone task page says when an open task's due date has passed (kosmos#9436 item 2, slice 3)

## The card
Feedback 2026-11-29: a task whose date window had closed still read as live. Slice 1 (duepast-9436, PR #9449) made the
board's Tasks row, task page, `kosmos task show` and `--all` rows say "passed". Its review (iteration 3) found the
iPhone task page also shows the due date (ios/Kosmos/TaskPageView.swift dueBlock) and says nothing; it was named as its
own slice. The Android app shows no due date.

## Finished looks like
- On the iPhone task page, under the Due picker, an open task whose stored due date has gone by on the phone's calendar
  shows "This date has passed and the task is still open." in the danger colour, the board page's sentence.
- Not while a new date is being chosen (the line is about the stored date), not on a closed task, not on today's or a
  later date, not on a date the phone cannot read (that case already says "Due <raw>").
- One rule, Board.duePassed (ios/Kosmos/TaskPageLogic.swift): a date has passed only once its whole day has ended,
  the board's engine/localstamp.js dayPassed. Closed is TaskPage.closed (progress.closed, else closedAt), as the page.

## Decisions
- Base: origin/main, not stacked on slice 1: the Swift rule is self-contained, so this merges on its own.
- The same dates as web.duepast-9436.test.js are run in ios/LogicTests/taskpage, so the phone's copy is held to the
  board's cases. Weakest premise: that parity by shared cases (not a shared file) is enough; the board's page and engine
  copies are held the same way.
- A plain Text, read in order by VoiceOver after the picker; no announcement (it is a state, not an event).

## Tests
ios/LogicTests/taskpage (run-taskpage.sh): ten dates, the midnight edge both sides, a closed task. 1225/1225 pass;
widening the rule to today fails 2. The view: `xcrun -sdk iphoneos swiftc -typecheck -target arm64-apple-ios16.0` over
ios/Kosmos/*.swift is clean, and a deliberate wrong member in the new line fails it (control).
