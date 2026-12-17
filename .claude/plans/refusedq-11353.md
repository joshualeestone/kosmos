# refusedq-11353: a refused call on an agent's screen is not its question

Card: kosmos#11353, part 1. (Part 2, a quiet line about a refusal, is not built here: Liu Kang decides it from the count on the card.)

## The problem

A permission rule refuses a step. Claude Code draws "Not run · permission denied" and "Reason: Permission to use Bash with
command ... has been denied." The agent then asks the person with `kosmos report needs_you "..."`. The card says Question, but
the conversation shows the raw screen instead of the question: `questionIn` (engine/chat.js) matches the marker
`/permission to/i` on the finished refusal, and the two thread routes in server.js use the reported words only when
`questionIn` finds nothing.

## Done means

1. With a refusal on screen, the reported question shows in the agent's own words. The test fails on main.
2. A real permission prompt is still read as the question, with an old refusal above it too.
3. It merges with quotebox-11311 (PR #11329, kosmos#11311) and both sets of tests pass together.

## The change

`refusedCallRows(lines)` names the rows of a refused call: the row "⎿ Not run · permission denied", the rows indented under
it, and the command block just above it. The marker loop in `questionIn` passes over those rows. Nothing else changes.

## Decisions

- Found by the head row and the indent, not by the words "has been denied": Claude Code cuts those off a long command.
- The command block is passed over too, because a command can quote a phrase such as "Do you want to proceed".
- The markers themselves stay as they are. `status.classify` reads them too, and narrowing `/permission to/i` there could
  hide a real prompt.
- quotebox-11311 changes the first line of `questionIn` (unsent text in the input box). This changes the loop, so both stay.

## Limits

- Claude Code only, from 2.1.351's drawing. Another provider's refusal, or an older drawing, is read as before.
- A refusal whose head row has scrolled off the top of the captured text is read as before.
- The agent's own words are read as before: after a refusal, "I was denied permission to post it" still counts as a live
  question. Measured over this Mac's records for 7 days: none of the agents' texts in the 10 blocks after a refusal held a
  marker phrase, and 12 of 10,818 texts did in all. If it shows up, the fix is in the thread routes, not here.
- Only the one command block right above the refusal is passed over. Several commands over one refusal has not been seen drawn.
- The weakest part: the block is found by the words "Not run · permission denied". If Claude Code rewords them, the old fault
  comes back, and no real prompt is hidden.
