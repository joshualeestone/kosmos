# fyitask-11672: the colleague instruction names the FYI task line

Card: kosmos#11672, the follow-up named in the review of PR #11669 (#11665, `kosmos task message --no-reply`).
Stacked on tasknoreply-11665; the PR opens after #11669 merges, rebased onto main.

## Built

One clause in the colleague instruction (`engine/messages.js` blockBody), after the `msg --no-reply` example: a task
message can be marked the same way, its line then ends "FYI, no reply requested" where it would say how to reply in the
task, and it may still be answered in the task. The direct-message sentences are unchanged.

`engine/fyitask-11672.test.js` pins the clause, keeps the direct-message sentence as its control, and ties the quoted
words to the ending the route really writes (server.js) and to the flag both CLIs' usage lines show.

## Decided

- **Placed after the example, not inside the direct-message paragraph.** That paragraph's "Otherwise, answer it" refers
  to a direct message; a clause in the middle would change what it refers to.
- **Every agent's instruction block changes** (healed through tellAgent's splice, kosmos#10451), as #11665's
  projects.js line did. Four lines, no new rule: it describes a line agents already receive once #11669 is served.

## Weakest premise

That this block is where an agent looks when a task line has no reply command. It is where the direct-message marker
is already explained, so the two are read together.
