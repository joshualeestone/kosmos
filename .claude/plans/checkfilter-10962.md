# checkfilter-10962: the task page's Conversation can show only its check results

Card: kosmos#10962 (split from #10936 ask 4, agent feedback 12-12).

## Problem
On a long task, the lines saying how its done-when checks went (an agent's report, `check-reported`, #8464; one
reported again after the task closed, `check-corrected`, #10880) sit among every other line of the Conversation, so
finding them means scrolling it all.

## Change (web/index.html only)
- Above `#tk-activity`, a line `#tk-act-filter` with one button, `#tk-act-only`, a toggle (aria-pressed):
  "Only check results" / "Show everything", and a count beside it while on: "Showing 3 check results; 12 other lines
  hidden."
- It shows only when the task has at least one check-result line AND at least one other line (otherwise there is
  nothing to filter, so it stays out of the way).
- The choice is per task: kept on the holder as the task's key (project id + number), so a redraw of the same task (an
  action, the five-second read, a tab return) keeps it, and opening another task shows everything.
- Toggling redraws from the events already read (kept on the holder), with no new fetch; the five-second read's
  "only if changed" test is unchanged, and the toggle redraw keeps the live region polite (the person asked for it).
- A pure helper `tkActOnlyChecks(events)` returns the check-result events, so a test can lift it.

## Not changed
- The engine, the CLIs and the phone: the CLI already has `kosmos task activity`; a filter there is not asked for.
- What counts as seen (#6947): marking the conversation seen does not depend on the filter.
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
