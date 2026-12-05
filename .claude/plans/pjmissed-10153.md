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
