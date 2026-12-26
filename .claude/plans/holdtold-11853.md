# holdtold-11853: mark a for-you hold as told when the message did not name the task

Card: kosmos#11853. Owner: Renet Tilley.

## The problem

A hold set with `--for-you` shows on the board as "not asked" until Kosmos sees the person told.
A direct reply counts only when it says "task N" (a bare #N is usually a card number). An agent
that asked in plain words ("which price do you want?") leaves the hold reading as unseen,
although the person was asked.

## The call (written on the card, comment 8078997564)

An explicit mark, not a looser automatic link. `kosmos task told <project> <task-number>` on a
for-you hold records it told by one message to the person in their direct conversation: never
told, the latest one at or before the question was put (within ten minutes), else the first one
after it; already told, the first one since that tell (asking again). A later "ok, noted" is not,
and a line the person sent after the agent's newest message is recorded as the answer. A line
between the ask and a later message of the agent's is not recorded (it may answer that later
message, and recording it would hide the question); the agent is told they wrote, and decides.

- It counts only when that message is no older than ten minutes before the question now standing
  was put: the for-you mark, or a later new reason (asking, then holding, in one turn is common).
  A new reason records no history event, so `tasks.setOnHold` stamps `onHoldAskedSince` when it
  drops the told marks.
- Residual, accepted: a message about the OLD question sent in the ten minutes before a new reason
  still counts for the new one. Only reading the words could tell them apart.
- It refuses with why when there is no such message, the hold is not for-you, or the caller holds
  no open part of the task.

Rejected: a looser automatic match, because a wrong match hides a question that was never asked.
Rejected: pointing at a message id, because direct messages have no stable ids.

Weakest premise: the latest message just before the question was put (ask, then hold), else the first after it, is the one that asked; an unrelated message right before a hold-then-ask is taken instead, and the agent sees which in the quoted words. Review rounds 9 and 10 (after the CI fix) moved the never-told choice from the earliest message in the look-back to this, which fails in a subset of the old rule's cases. What would change it: agents
usually telling people in rooms, which would mean accepting a room post too.

## Pieces

1. `engine/holdtold.js` `markTold(who, projectId, n)`: checks the hold, reads when it was marked
   for the person (`askwait.markedSince` on the task's history) and picks the agent's direct
   message that asked (the rule in the Decided section above), then stamps through `noteTold` as a reply tell (`marked: true` names the task, so the
   words are not read for a number). Running it again with no newer message changes nothing
   (`already`). Any newer direct message counts as asking again and reopens an answer, whatever
   its words, which is why the help says to mark again only after asking again.
2. `server.js`: the existing `POST .../task/<n>/told` route (#5836, a repeating task's reading)
   takes the hold path first when an agent calls it on a for-you hold of a task that does not
   repeat. Answer `{ hold_told: { at, first, already } }` or the refusal's status and words.
3. `install/kosmos` and `tools/windows/kosmos-cli.js`: say the new answer, and one help line under
   `task told`. The verb already exists, so no new verb and no parity change.

## Tests

- `engine/holdtold-mark-11853.test.js`: marks, idempotent, never after a later tell, the ten-minute
  window, only the agent's own words, refusals.
- `server.holdtold-mark-11853.test.js`: the route end to end through `/api/reply`.
- `cli.task-told-hold-11853.test.js`: both CLIs' answers and help line.

Each new branch was taken out once and its test went red, then restored.

## Not done

- A for-you hold on a repeating task: `told` there keeps its #5836 meaning (what the person was
  told of the reading), and the help line says the hold use is for a task that does not repeat.

- A room post as the tell: rooms already count when the post names the task.
- A hint in `task hold --for-you`'s own output: the "not asked" state on the board already says it.
