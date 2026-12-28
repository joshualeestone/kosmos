# kosmos#11936: two misleading or missing lines from kosmos task

## What the card asks
1. Closing a built task right after leaving an evidence message: a hint reads as though the close failed.
2. A task message from the task's only holder reaches nobody, with no warning and no --to hint.

## Measured first (sandbox board, both CLIs, before any change)
- The close itself prints only "Closed task N on P." The misleading line comes from the MESSAGE before it: the review
  hint (taskReviewHint, kosmos#9515) names only `kosmos task built` and ends "a message alone leaves it waiting", so a
  reviewer who then closes the task reads its own close against that line.
- The sole-holder case already said "Nobody else is assigned to it, so no agent was woken; your message stays on the
  task", plus "To tell an agent anyway, name it: --to <agent>." That is after recording, and it does not say the sender
  is the one holder.

## Decided
- Review hint: name close as the other way out, and say the wait lasts "until one of those", so a close right after
  it is consistent with the line. The summary sentence (#11666's wording) is not changed.
- A REPEATING task keeps the old line, with no close (review 1): closing one ends its rule, and the board refuses an
  agent's close when the person set the repeat or the reviewer. The test pins both arms.
- Sole holder: both CLIs print their own line for "Nobody else is assigned": you are the only one assigned, no other
  agent saw it, it stays on the task; --to next time or kosmos msg now; sending it again records it twice.
- NOT refusing or asking before recording. A holder's note on its own task is a real use (item 1's evidence message is
  exactly that), the CLI is non-interactive, and a refusal would break it. Weakest premise: that an agent reads a line
  after the send as well as one before it. What would change it: a report of a message that should have reached
  someone and did not, despite this line.

## Tests
- server.task-final-word-6066.test.js: the review line's regex names close with the same project and number; a close
  after the line ends the wait (control: the message alone leaves it built).
- cli.task-message-to-7408.test.js: the sole-holder line from both CLIs, recorded once, exit 0; controls: a task nobody
  holds keeps its own line, a task with another assignee gets neither.
