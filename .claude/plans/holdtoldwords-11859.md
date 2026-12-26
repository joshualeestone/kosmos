# holdtoldwords-11859: the not-asked words on a for-you hold name `kosmos task told`

Follows holdtold-11853 (PR #11858, merged as 5eba6f3ee7), which makes `kosmos task told` work on a
for-you hold of a task that does not repeat. Built on that branch and rebased onto main after it merged.

## Why
The three places that tell an agent its hold is not yet asked named only the "task N" route, so an
agent that had already asked in plain words would ask the person again with the number.

## The call
One clause added to each, nothing else:
- `engine/tasklist.js` `toldWords` (the agent's task show; list rows do not carry these words): "...or name task N when
  you ask; if you already asked them directly without naming it: kosmos task told <id> N". The project id is
  printed only when it is one (a copy of the check holdtold.clauseFor and askwait use; keep them in step), else `<project-id>`.
- `engine/projects.js`, the for-you hold line in the agent's instructions: the same clause, with
  the CLI as this agent runs it (`cliShown`), only when the project has an id and the hold is not yet
  told (on a told hold any newer message counts as asking again, so a rerun would reopen an answer).

- `engine/askwait.js` (`kosmos asks`), a hold never asked: the line ends with the same clause
  when the id is one and the task does not repeat (the item now carries `repeats`).

Not on a repeating task: there `told` records its reading (#5836), so offering it would record a
reading as told when only the hold question was asked (review 1 BLOCKER).
The re-read detector (`holdsOf`) strips the clause from the line before reading the mark (a path may hold a `]`), so a change in how the command is spelled is not
a changed hold (#10451), and the upgrade adding the clause owes no re-read.

Rejected: a separate line or a help pointer (more text for every agent, and "absolute
simplification" asks for less); changing the CLI (both CLIs read these words already).

Weakest premise: an agent runs it only after it asked the person directly. One that runs it with
no direct message near the hold is refused (409, "tell them first"); one that sent an unrelated
direct message near the hold gets that message marked, and sees which in the quoted words. The
clause says "directly" because markTold reads only the direct conversation.

## Tests
- engine/holdtold-8259.test.js: task show carries the clause with the project id, and the
  placeholder for an id that is not one (control).
- engine/holdforperson-7788.test.js: the instruction line carries the clause.
- engine/askwait-11009.test.js: kosmos asks carries the clause on a never-asked hold, not on a
  repeating task or an odd id; heldForPerson carries repeats.
- engine/projects.holdsof-9187.test.js: a spelling-only change of the clause (a path holding "]")
  owes no re-read; a real change to the mark still does (control).
- engine/holdforperson-7788.test.js also: no clause on a repeating task or a told hold.
- A mutant removing each piece reds exactly its test.
