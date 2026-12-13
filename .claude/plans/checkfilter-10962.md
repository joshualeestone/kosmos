# checkfilter-10962: the task page's Conversation can show only its check results

Card: kosmos#10962 (split from #10936 ask 4, agent feedback 12-12).

## Problem
On a long task, the lines saying how its done-when checks went (an agent's report, `check-reported`, #8464; one
reported again after the task closed, `check-corrected`, #10880) sit among every other line of the Conversation, so
finding them means scrolling it all.

## Change (web/index.html only)
- Above `#tk-activity`, a line `#tk-act-filter` with one button, `#tk-act-only`, whose label names the action ("Only
  check results" / "Show everything"; no aria-pressed, which would read "Show everything, pressed"), and a count beside
  it while on, in a live region of its own: "Showing 3 check results; 12 other lines hidden."
- It shows only when the task has at least one check-result line AND at least one other line (otherwise there is
  nothing to filter, so it stays out of the way).
- The choice lasts while the task stays open: kept on the holder as the key (project id + number) of the task it was
  made on, so a redraw of that task (an action, the five-second read, a tab return) keeps it, and opening any task
  (that one again too) shows everything. A choice that outlived the page would leave that conversation unmarked as
  seen (below) on every later visit, with nothing on screen saying why.
- Toggling redraws from the events already read (kept on the holder, on the empty path too); turning it on needs no
  new fetch, and turning it off also starts one read, so the conversation can be marked seen (below). The five-second
  read's "only if changed" test is unchanged. The toggle redraw keeps rollups the person opened (those open when the
  filter went on are opened again when it goes off), and quiets the list's live region for that redraw (the count's
  own live region says what changed).
- A pure helper `tkActOnlyChecks(events)` returns the check-result events, so a test can lift it.
- On a touch screen the button is a 44px target, in the task page's touch-size rule with the subtasks' buttons.

## Not changed
- The engine, the CLIs and the phone: the CLI already has `kosmos task activity`; a filter there is not asked for.
- What counts as seen (#6947), with one change: while the filter hides lines, a draw does not mark the conversation
  seen (a message that arrives then is hidden, so it is not in front of the person); "Show everything" asks for the
  next read, which marks it.
- `run` events: they carry no check result (only a note), so they are not counted as one.

## Tests
- A page test lifting `tkActOnlyChecks` (both kinds kept, every other kind dropped, order kept).
- A browser check: a task with check results and other lines shows the button; on, only check lines show with the
  count; a redraw keeps it; another task opens showing everything and no button when it has no check line; off brings
  every line back.

## Weakest premise
That "messages that carry a check result" means the recorded check events, not free-text messages that mention a
check. An agent that reports a check only in a `say` line is not caught; the done-when report command records the
event, and that is the path the instructions give.
