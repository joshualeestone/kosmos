# duepast-9436: an open task whose due date has passed says so (kosmos#9436 item 2, slice 1)

## The card
Feedback 2026-11-29: an agent had a held task, waiting on the person, scoped to a date window that closed today. The
board still showed it as a live held item, with no sign the window had passed. Ask: when a task's time window ends,
surface it on the card and to its holder, the way a met hold already tells its owner (engine/holdstale.js).

## What "a task's date window" is in the product
A task has one date field, `dueDate` (YYYY-MM-DD, kosmos#768; set on the task page, through POST
/api/project/<id>/task/<n>/due; no CLI verb sets it). Nothing
schedules on it, and nothing read it after it was set except to print it. A hold's own time condition
(`onHoldUntil.at`) is a different thing and is already handled: holdstale.js tells the owner when it is met, and the
--all row says "its hold's condition is met". So the gap is the due date.

## Finished looks like
- The Tasks row of an open task whose due date has gone by reads "due <date>, passed", in the missed colour; a closed
  task, a date still to come, today's date, and no date print as before.
- The task page shows "This date has passed and the task is still open." under its Due field, on the same rule.
- `kosmos task show` prints `Due: <date> (the date has passed and the task is still open)` on the same rule.
- A `kosmos task list --all` row (and a one-project --mine row) adds "due <date>, passed" after what it waits on.
- One rule: a date has passed only once its whole day has ended on this computer's calendar
  (engine/localstamp.js dayPassed). The page keeps a copy (tskDuePassed), and web.duepast-9436.test.js runs both on
  the same dates.

## Not in this slice (slice 2)
- Telling the holder in its session when the date passes (a sweep like holdstale's met-hold line, told once per date,
  inside Agent Communication's limit). This slice makes the fact visible wherever the task is read; slice 2 pushes it.
- The iPhone app's task page (ios/Kosmos/TaskPageView.swift dueBlock) shows the due date and does not say it has
  passed (review 3). It needs a Swift copy of the rule and a LogicTests case, so it is its own slice, recorded on
  kosmos#9436. The Android app does not show a due date.

## Decisions
- Called "passed", not "overdue": a held task waiting on the person is not late through the agent's fault, and the
  card's words were "the window closed".
- A date is a whole day: it passes at the following midnight, not at its start, so a task due today never reads as
  passed.
- The page and the CLI each read "today" from their own computer's clock. The board, its page and the CLI run on one
  computer in the normal case; a phone reading the page in another zone could differ by a day at the edges. Weakest
  premise: that this edge is acceptable for an information line.
- The page's copy of the rule is a second derivation, kept because the page cannot load engine modules; the parity
  test makes a drift fail.

## Tests
web.duepast-9436.test.js: parity on 11 dates plus the midnight edge and a closed task; the row (passed, to come,
closed, none); the task page note and its painter; task show; --all rows including the reported case (held, waiting
on the person). Perturbed: the CLI rule off and the page rule widened to today each fail their tests.
