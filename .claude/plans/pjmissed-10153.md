# pjmissed-10153: a project whose repeating task waits on the person for a missed run says so (kosmos#10153)

Stacked on missedtell-10146 (PR #10156), which counts these tasks for the app icon (missedtell.missedForPersonCount).

## The call
- engine/projects.js: the summary carries missedForYou, by the icon's own rule. None on an archived or paused project,
  never throws.
- web/index.html: pjNeedsPerson counts it (the Issue tile and its filter); pjPillOf shows a calm pill, "Missed run",
  below an agent's Issue or Question and below a task held for the person, above Paused. "Question held" is not shown
  over it, as it is not over a held task.
- iPhone: Board.ProjectRow.missedForYou, ProjectWord.missedRun ("Missed run"), the calm question colour.

## Rejected
- "Question": nothing is asked; the row's own sentence (#10146, Mona Lisa) offers a choice, not a question.
- A red Issue: it is not something wrong with an agent.

## Weakest premise
The label "Missed run" is mine, not design's: Mona Lisa is asked. Changing it is one string in each place.

## Review 1
- A test for the person-reviewed path (#4787), which no test covered.
- Comments name the new case (pjNeedsPerson, the iPhone's word order).
- Accepted: the summary walks each open repeating task on every projects list; about 38 ms at 50 projects of 40
  repeating tasks with 200 long down times, 1 ms with none. Join the down times once per list if it ever shows.

## Design (Mona Lisa, 12-05 17:55): "Missed run" is right, and its ranking.

## "Leave it" (Mona Lisa, 12-05 17:55): the row's own words as a button
- The row waiting on the person for a run missed while Kosmos was off has a "Leave it" button beside its sentence.
  POST /api/project/:id/task/:n/missed-leave, the screen only (an agent token is refused): it stores the latest missed
  run as repeatMissedLeftAt, and unreviewedMissedDown lets that run and earlier ones go. A later miss brings it back.
  The row, the project's pill and the icon all clear, since they share the rule.
- Writing to the agent does not clear it (Mona: if the agent never runs it, the row is the only thing still saying so).
  If people wonder why it stays, add "Asked" beside it then, not now.
- Not done: the iPhone shows the sentence but has no button yet; its row actions are app work, filed on the card.

## Review 2
- A refused leave wrote the project store (mutate always writes): checks now read first, mutate only on success. Tested.
- A task nobody is on could be left (it has no row): refused, as missedForPersonCount skips it. Tested.
- tskLeaveMissed was covered only by source regexes: lifted and run with a stubbed fetch (URL, method, messages,
  repaint, busy guard).

## Review 3
- After Leave it the row stayed red and the agent was still nudged for the left run: the leave is now a floor in
  taskrepeat.dueSlot, so the left runs are neither due nor missed, as if they had run. unreviewedMissedDown's own check
  is gone (missedRuns answers it). A rule set later already measures past the leave. Tested (row, icon, due, missed).
- The leave is in the task's history ('missed-left', "Missed run left for the next run"), page and engine phrasers.
- The button's spoken name starts with its visible words and names the project; hover like Undo; the route block
  moved above the #4787 comment it had split from its route.
- Not done: a Mac moved to a time zone further west can recompute a left run later; rare, left.

## Review 4
- A run for a left slot was stamped late: runIsLate honours the same floor. Tested with a control.
- The history line says how many runs were left ("3 missed runs left for the next run").
- Stopping the repeat drops repeatMissedLeftAt with the rule's other fields. Tested.
- The summary's comment says it counts without the icon's needs-you map, and why that is harmless.
- The route sat between the built-mark comment and its route; it now sits between two finished routes.
- Accepted again: the summary's walk per projects list (measured in review 1).

## Review 5
- The iPhone's task history showed the bare word "missed-left": it now words it as the page and the CLI do. Tested.
- The paused/archived guard on a leave had no failing test: one, with a control.
- Closing a task (both paths) drops repeatMissedLeftAt with the rule. Tested.
- kosmos task show's missedLine said "since then" of runs that were left: it says they were left.
- The button sits right after "...or leave it for the next run.", not at the end of the line.

## Review 6
- The iPhone offers "leave it for the next run" with no button: still true there (waiting lets the next run clear it);
  the button is kosmos#10161.
- A 409 because another tab or the run got there first reads "Task N is no longer waiting on you", not an error.
- The capped history line says "More than 99 missed runs left", as the missed line does, on all three surfaces.
- The run list keeps a left run as missed (it did not happen); pinned by a test. The history line says it was left.
- The button's fallback (sentence not found: end of the line) is tested.

## Review 7
- missedLine's never-run branch dropped left runs from its count without saying so: it says they were left. Tested.
- The run list (occurrences) called a run late that runIsLate did not, after a leave: it applies the same floor. Tested
  with a control.
- The pill's "?" glyph: Mona Lisa approved "Missed run" knowing it uses the calm Question style (m10393, m10394).

## Review 8 (the last round, by the 8-round cap)
- On a touch screen the 44px inline-flex rule made "Leave it" grow its mid-sentence line (45px to 66px, measured in a
  touch context): it now takes a 50px tap area from padding cancelled by margins, and the line stays 45px.
- Deferred, as intended and already stated: a person-reviewed missed run counts on the project pill with no Leave it
  (it clears when the task runs or its reviewer changes); the summary counts without the icon's needs-you map.
- CI's browser-check gate (#1720): render-tasks-view-3559.js presses Leave it in a real browser (light and dark): the row
  leaves Needs Your Decision and the red, and the page says so. Both gates pass locally.
