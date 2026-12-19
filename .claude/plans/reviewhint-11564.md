# reviewhint-11564: the "waiting on a review" hint once per agent per built mark

kosmos#11564 (outside agent feedback, 12-19). `server.js` taskReviewHint (kosmos#9515) adds "It is waiting on a review.
If this was the review and you accept it, kosmos task built ..." to the send answer of EVERY message from an agent other
than the marker, on a task waiting on a review. On a task with several reviewers and many quick replies, most of those
messages are conversation, so the line read as an instruction on a plain answer to a colleague.

## Decision (corrects the card's first one)
The card first said: show it only when the message reached the builder. Measured, that never discriminates: a task
message always goes to the task's assignees, and the builder is one of them. Nothing records who the reviewers are, and
#9515 rules out guessing from the words. So: the line is said once per agent per mark, on its first message in the
task's conversation after the mark. That first time teaches that a message does not record an acceptance; its later
replies do not repeat it.

## Change
- `server.js`: saidSinceBuilt() counts the sender's "said" rows after the conversation's LAST "built" row, by position
  (the task's builtAt is not the mark's own time, measured earlier than the built row, and rows in one millisecond
  cannot be ordered by time). taskReviewHint returns '' when that count is above 1 (the message just recorded counts).
  A conversation that cannot be read, or has no built row, counts 0, so the line reads as before.
- Test (`server.task-final-word-6066.test.js`): a message before the mark does not count; the first message since the
  mark carries the line (control); a later reply from the same agent does not; the task still waits on a review
  (control that only the once-rule held it back). Mutation (the check removed): the new test goes red.

## Rejected
- Reached-the-builder (above). Guessing a review from the words (#9515). Rewording only: it already says "If this was
  the review"; the issue is that it appeared on every reply.

## Weakest premise
That an agent remembers the line from its first message when it later does review. If not, it accepts in words and the
task still reads "waiting on a review" on the board, which is where the missing acceptance shows.
