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
- `server.js` onceReviewHint(), at the task message route: the line taskReviewHint gives (which stays a pure test of
  the task) is passed on only the first time for each key: project, task, the mark's builtAt and the agent. A new mark
  is a new key and says it again; nothing is recorded before a review is waited on, so a wait switched to a review is
  told the first time too. The key is recorded at the moment
  the line is said, so two quick messages cannot both miss it. Kept in memory, at most 2000 keys, oldest dropped; a
  restart forgets and the line is said once more (the safe direction).
- Tests (`server.task-final-word-6066.test.js`): the first message since the mark carries the line (control), a later
  reply does not, the task still waits (control); and a wait switched to a review after the agent already wrote still
  says it once. Mutation (the memory check removed): 3 red, all three #11564 tests; (the mark time out of the key): 1 red.

## Iteration 1 (review)
The first build counted the agent's messages after the conversation's last "built" row. Two faults: a wait switched
to a review writes no row at all (tasks.js setBuilt, waitsOnly), so the count anchored on an older mark and the line
never came; and the count was taken after the deliveries were awaited, so a second quick message made both miss it.
Replaced by the keyed memory above, which also drops the per-message read of the conversation.

## Iteration 2 (review)
- Deferred: a review wait cleared and set again on the SAME mark (a wait-only correction keeps builtAt) is the same
  key, so the line is not said again. The agent already heard it on this very mark; a new mark says it again.
- Deferred: the key is spent when the line is built, even if the sender never reads the answer. A send that fails
  before the answer still throws first; the rest is the weakest premise below.
- Taken: the comment rewrapped; a Set in place of a Map whose values were never read; a test comment corrected.

## Iteration 3 (review)
- What the task waits on is out of the key: a key is recorded only when the line is said, which is only while a review
  is waited on, so the term was always the same. The comment now says why a switched wait is told.
- Added: a new built mark says it again to an agent that already heard it (red if the mark time leaves the key).
- The comment says the key is spent whatever happened to the delivery.

## Rejected
- Reached-the-builder (above). Guessing a review from the words (#9515). Rewording only: it already says "If this was
  the review"; the issue is that it appeared on every reply.

## Weakest premise
That an agent remembers the line from its first message when it later does review. If not, it accepts in words and the
task still reads "waiting on a review" on the board, which is where the missing acceptance shows.
