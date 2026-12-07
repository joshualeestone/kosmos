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
- engine/tasks.js setPartClosed: closing a part through the part route names its agent on the part-closed row, and
  on the task's closed row when that was the last part. A part put back names nobody, as before.
- engine/feedbackday.js taskChanges: a `closed` row with replacedBy is listed as "closed as replaced".

## Checked, unchanged
- The task's activity text (engine/taskactphrase.js and web/index.html) ignores `by` on these rows.
- tasks.js AGENT_ROW has no `closed` entry, so agentOnlyHistory (#7151) reads the same.

## Not done
- Closes recorded before this change name nobody, so a day before it still reads as none.

## Steps
1. [x] Record the closer; label the replaced close.
2. [x] engine/feedbackday-close-10424.test.js (4 tests, all fail on main's two files).
3. [ ] Review, PR.
