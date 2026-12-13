# kosmos#10725 part 2: the kept commit after an accepted build

## Finished looks like
After the person accepts a repeating task's build (kosmos#10704) its commit stays. Until a later build sends its own, the
Tasks row says "The accepted build was saved as change <sha>" (not "Saved as change", which read as the next build's), and
`kosmos task show`'s Commit line ends "; the build the person accepted". A commit recorded after the accept (landedAt), and a
task never accepted, read as before.

## Changes
- web/index.html tskRow: `landedAccepted` / `savedAs`, used by the open and the closed-only-on-this-computer lines. The
  missing and unknown lines on a closed task are about whether the change exists, so they are unchanged.
- engine/tasklist.js: the Commit field's ending.
- web.acceptcommit-10725.test.js: the row (lifted tskRow) and task show, each with controls.

## A later close's closedHow: decided, unchanged
The card names that a later close reads closedHow from the kept commit ('change' when it is on a remote, else 'unbuilt').
Kept as it is: the commit is this task's work, accepted by the person, so "closed with a change" is true of the task. Saying
otherwise would need the engine to tell a close after an accept from any other close, which no reader asks for. What would
change this: a reader who takes "with a change" to mean the close's own last run produced it.

## Review 1: the same commit sent again after an accept
setBuilt restamped landedAt when an unmarked task was sent the commit it keeps (sameAgain needs a mark), so the next build
re-sending the accepted commit made it read as new work. Now an unmarked task sent its kept commit (same sha and repo) keeps
when and by whom it was recorded. Reached only after an accept: unmark, withdraw, reopen and new parts drop the landed fields,
and a closed task refuses a commit. Accepted consequence: a next build that does real work but commits nothing new still reads
as the accepted build's, which is true of the commit shown.
