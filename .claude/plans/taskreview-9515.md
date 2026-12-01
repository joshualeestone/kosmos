# taskreview-9515: who a task message tells, before it is sent; and how to record an acceptance (kosmos#9515, slice 2)

## Why
Ask 2: who is told was said only after the message. Ask 3: a reviewer accepted in a task's conversation and the task still read
"waiting on a review", so a reader could not tell whether review work remained.

## Finished looks like
- `kosmos task show` (both commands, one copy: engine/tasklist.js showLines) says "A message here tells: ..." on an open task, by
  the message route's own rule; or "nobody, unless it names an agent with --to".
- An agent other than the marker that writes in a task built and waiting on a review is told, in the answer to its message, the
  command that records an acceptance (`kosmos task built`), which already ends the wait (#8934).

## Decided
- Rejected: reading acceptance out of the words (a guess, as #6066 ruled), and a dry run before a message (a second command
  nobody would run; `task show` is already what an agent reads).
- Asked 3 as "show the acceptance beside the state": the record exists (the mark ends the wait, and shows who made it), what was
  missing is that a reviewer's words are not that mark. So the line goes to the reviewer at the moment it writes.
- Review 1: never for a holder whose own part is open and unreported (its mark would report it finished); an agent switched off in
  the project is said to be off (the board adds `switchedOff` to the row), not told.
- The line is never for the latest marker, the screen, a marker nobody could name, or an agent whose own file is delivered (its plain
  mark takes its file off). The board says who has left only for open parts, so an agent with only finished parts reads "if still
  on this project".
- WEAKEST PREMISE: that an agent reads `task show` before it writes; slice 1's reply line covers one that does not.

## Checks
Eight mutants, each red. The mark the line names, made by a named agent (setBuilt), ends the wait; the message alone does not (control).
