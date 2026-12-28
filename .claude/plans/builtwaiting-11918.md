# builtwaiting-11918: the unopened-built nudge offers "waiting on the person"

## Finished looks like
The line Kosmos sends a builder about built work the person has not opened for two weeks also offers, as a fourth choice, marking it as waiting on the person without messaging them, naming the command (`kosmos task built <id> <n> --waiting person`, which keeps the note and tells nobody). It is offered only to the agent whose mark it is, never while the mark waits on a review or already on the person, and only for a project where another agent gathers what the person needs to see.

## Built
- `engine/builtunseentell.js`: each item carries `waitOnPerson` (reader is the builder and the last marker; the mark waits on neither `person` nor `review`); `tellText` adds the sentence for one task and for several.
- `engine/builtunseen-11206.test.js`: the wording test (controls: a task already waiting on the person is still told about, without the choice; on a review task neither the builder nor the reviewer gets it), and a test that follows the command: `setBuilt` reads it as wait-only (the board's `ready` notice is skipped for exactly that), keeps the note and the mark's time, and the nudge is not sent again. Controls: a new note, or a mark from another agent, is not wait-only.

## Decided
- The flag is `task built --waiting person`, not `task hold --for-you`: the card names "the existing waiting flag". A hold would also take the task out of this nudge for good.
- No note in the suggested command (review 1, BLOCKER): a mark with a new note is new work, and the built route sends the person a `ready` phone notice for it. The wait-only form, from the agent whose mark it is, keeps the note and sends nothing. The reporter asked for a one-line note; the existing note is what the gatherer reads, and an agent that wants new words there knows the note form.
- Not on a review wait (review 1): replacing it ends the review unreviewed, and the reviewer is never nudged again.
- The line for several tasks names the tasks the choice fits (review 2): a bare `<task-number>` let a builder apply it to its own review wait, or to a task whose last mark is not its own, which would end the review or notify the person and drop the note.
- Review 3: the line for several names only the fit tasks it shows (the rest are counted, "and 4 more of yours"), puts the number in the command when one task fits, and opens with "Or," after the other choices. The builder is compared with the mark's `builtBy` exactly, as `setBuilt` does, so a spelling difference means no offer rather than a new mark. "changes only what it waits on" replaces "keeps your note" (a mark may have none).
- Round 4 (NITs only, converged): "instead of putting it in your message" after the wake sentence, and a lone fit task past the five shown is named by number.
- Words: "messages nobody", and "make sure that agent has it" (review 2): the nudge does not come back for this mark, so the gatherer must have it.
- Worded "If another agent gathers what your person needs to see" (the card's weakest premise): without it the choice reads as a way to park work quietly.
- Rejected: offering it to a reviewer (their line asks for a review), and offering it when the mark already says it waits on the person.

## Weakest premise
One report. A builder with no gatherer in the project could still take the choice and send the person nothing; the line's condition is the only guard. The wait-only mark keeps its time, so this nudge is not sent again for it: once the task says it waits on the person, the gatherer owns getting it seen.

## Checks run
builtunseen-11206 21/21; with the related suites (duepasttell, hold*, missedtell, repeatfix, taskwake*) 161/161. Mutants: the choice offered when the mark waits on the person, on a review, or to a builder who is not the last marker, each fail the wording test.
