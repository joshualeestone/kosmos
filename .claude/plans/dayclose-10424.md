# dayclose-10424: kosmos feedback day counts the tasks an agent closed

Card: kosmos#10424 (from feedback).

## Finished looks like
For an agent that closed one task and closed another as replaced, `kosmos feedback day` lists both under "Tasks
you changed today" ("#a: closed", "#b: closed as replaced"). Both CLIs (install/kosmos and
tools/windows/kosmos-cli.js) print engine/feedbackday.js digest, so one change covers both.

## Cause
The day summary counts only transcript rows that name the agent (`by`). The close route knew the agent from its
token (server.js passes `closedBy: actor` to tasks.close) but the `closed` and `replaced` rows were written without
it, so a close named nobody.

## Change
- engine/tasks.js setClosed: `closed` and `replaced` rows carry `by: closedBy` when the close route named an agent.
  Never for the person, the page or a caller that names nobody (the bulk route, the Assigner), as a reopen's `by`.
  A subtask closed with its parent carries the same closer.
- engine/tasks.js setPartClosed: a new `closedBy` option names the closer on the part-closed row, and on the task's
  closed row when that was the last part. A part put back names nobody, as before. server.js's part route passes it
  only when the caller's agent token named it (processCaller's byToken), as the task close route does; a pane claim
  is advisory, so it still names the room notice and the built mark's `by` (unchanged) but is never credited with a
  close. Pinned: a part closed with `by` and no `closedBy` credits nobody.
- The `not-run` row (a closed task marked never run later) carries the closer too.
- engine/feedbackday.js taskChanges: a `closed` row with replacedBy is listed as "closed as replaced", one with
  notRun as "closed as not run" (the activity says "Closed as replaced by task N" and "Closed without running"). A
  close marked replaced or not run later keeps its own row kind ("replaced", "not-run"); left as it is.
- hadDay reads the same taskChanges, so a day whose only work was closing tasks now counts as a day: the feedback
  nudge (engine/feedbacknudge.js) asks that agent for its report, as it should.

## Checked, unchanged
- The task's activity text (engine/taskactphrase.js and web/index.html) ignores `by` on these rows.
- tasks.js AGENT_ROW has no `closed` entry, so agentOnlyHistory (#7151) reads the same.
- taskchat progressTimes and receipt.js holdsFrom read these rows by kind and part, not `by`.

## Not done
- Closes recorded before this change name nobody, so a day before it still reads as none.

## Steps
1. [x] Record the closer; label the replaced close.
2. [x] engine/feedbackday-close-10424.test.js (11 tests, the last pinning that server.js's close and part routes pass the closer; the first four failed on main's two files when written, the later ones cover what review added).
3. [ ] Review, PR.
