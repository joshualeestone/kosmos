# keptnewer-11563: a kept task line says how many newer lines on its task follow it

kosmos#11563 (outside agent feedback, 12-19). Task messages to an agent whose input box held unsent text are kept and
typed later, in order (`engine/limitqueue.js`). The reader saw the oldest alone, acted on it, and crossed with newer
lines on the same task already waiting behind it.

## Decision
A marker, not a new ordering. When a kept task line is typed, its kept note says how many kept task lines for the
same task (any sender) are still behind it in the agent's file: "[kept for you while ...; sent <time>; 2 newer lines
on this task are kept behind it]". The last carries none.

## Change
- `engine/limitqueue.js`: withNewer(e, entries, maxText) counts the kept task lines for the same project and task
  after `e` in the file as read just before typing; keptNote adds the clause when `newer` is set. As asTyped's
  "written to since" clause, the count is left off when the longer line would not fit chat's limit, so a line never
  becomes too long to type and holds the queue. Entries with no task (kept before #5842) are not counted.
- Tests (`engine/limittask-5805.test.js`): four kept lines (three on task 12, one on task 13 between them), typed in
  one sweep: 2, nothing, 1, nothing; and withNewer's fit and no-task cases. Mutation (withNewer bypassed): 2 red; (the project match dropped): 1 red; (the `done` exclusion dropped): 1 red.

## Iteration 1 (review)
- messages.js laterRoom (#6065's reserved room for text added to a kept line later) now also measures a task line's
  note with the largest count (MAX_KEPT - 1). Today's room is set by a longer note, so no test can go red on the
  current text; the new latemark-8016 test compares laterRoom (now exported) with the counted note and guards the next
  change: with the clause 80 characters longer it passes when laterRoom measures it and fails when it does not.
- Entries already typed or dropped this run whose removal failed (`done`) are not counted.
- A built notice on the same task is counted on purpose: it is news about the task the reader should see first.
- New test: a run capped at PER_RUN still counts the lines left for the next sweep.

## Iteration 2 (review)
- The room test reworded and retitled to say what it can catch (above); the withNewer comment rewrapped and the count's
  comment says an entry claimed by another path is still counted, since it is still coming.

## Iteration 3 (review)
- Wording: "N newer lines on this task are kept behind it". It is true when the line is typed and promises nothing
  about when, or whether, those are typed (a later one can still be dropped); "line" also fits a built notice.
- withNewer takes the set of entries already typed or dropped (default: the run's own), so a test can pin that
  exclusion; new cases pin it and the project match, each with a control.

## Rejected
- Newest first: a correction often makes sense only after what it corrects.
- Folding the kept lines into one: each has its own delivery record and task conversation row (#5842).
- A sender's "superseded by my next message" mark: a separate change to the task message route; its own card if this
  is not enough.

## Weakest premise
That the reader sees the clause before acting. It sits at the end of the line, where the kept note already is.
