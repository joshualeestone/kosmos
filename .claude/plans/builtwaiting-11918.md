# builtwaiting-11918: the unopened-built nudge offers "waiting on the person"

## Finished looks like
The line Kosmos sends a builder about built work the person has not opened for two weeks also offers, as a fourth choice, marking it as waiting on the person with a one-line note, naming the command (`kosmos task built <id> <n> "<what they need to check>" --waiting person`). It is offered only to the builder, only when the mark does not already wait on the person, and only for a project where another agent gathers what the person needs to see.

## Built
- `engine/builtunseentell.js`: each item carries `onPerson` (the mark's `builtWaitingOn === 'person'`); `tellText` adds the sentence for one task and for several.
- `engine/builtunseen-11206.test.js`: one test, with controls (a task already waiting on the person is still told about, without the choice; a reviewer and the builder are both told, and only the builder gets it).

## Decided
- The flag is `task built --waiting person`, not `task hold --for-you`: the card names "the existing waiting flag", and a new built mark goes to the task's other assignees and the holder of the task above, never to the person, which is the "no message" the reporter wanted. A hold would also take the task out of this nudge for good.
- Worded "If another agent gathers what your person needs to see" (the card's weakest premise): without it the choice reads as a way to park work quietly.
- Rejected: offering it to a reviewer (their line asks for a review), and offering it when the mark already says it waits on the person.

## Weakest premise
One report. A builder with no gatherer in the project could still take the choice and send the person nothing; the line's condition is the only guard. A new mark also restarts the two-week clock, so the nudge comes back once more if the person still has not opened it, which I read as right.

## Checks run
builtunseen-11206 20/20; with the related suites (duepasttell, hold*, missedtell, repeatfix, taskwake*) 160/160. Mutant: the choice offered even when the mark waits on the person fails the new test.
