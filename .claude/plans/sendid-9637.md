# sendid-9637: a message that may or may not have gone gets a send id (kosmos#9637, slice 1)

## Why
On a busy board `kosmos msg` gives up and prints "The message may have been delivered; with no id, kosmos msg
--status cannot check it" (exit 3). The agent cannot tell whether it arrived, so it rechecks or repeats. The board's
repeat check (#4580) is in memory and lasts five minutes, so a repeat after a board restart, or later, is a second copy.
The card's rule: the answer must never be "may or may not". Splinter 12-01: slice 1 is the honest words plus the id;
the reading side (--status by send id) is slice 2.

## What
- The CLI (install/kosmos and tools/windows/kosmos-cli.js) mints a send id (32 hex) for a message and sends it as
  `send_id`. It keeps the id in a private pending file keyed by a hash of (board, sender's token, to, in-reply-to, fyi,
  text) under the installed Kosmos's state folder, so the SAME message sent again carries the SAME id. An answered send
  removes the file; an unanswered one keeps it (one day at most).
- The board (server.js /api/msg) takes an optional `send_id` (32 lowercase hex; anything else is refused, 400) and
  records it on the message row. engine/messages.js sendWithDelivery answers a send whose sender already has a row with
  that send id with that row's receipt, marked duplicate, before anything is delivered. It is read from the log, so it
  holds across a board restart and at any age; the index is built incrementally (one pass over new rows), not a scan
  per send, since #9637 is about scans per send.
- The words on giving up, when the id is kept (both CLIs, the same sentence; pinned in cli.msg-noprobe-9243.test.js):
  "...so this computer cannot tell yet whether the message was delivered. Its send id is <id>. Sending the same message
  again is safe: Kosmos keeps one copy of a send id, unless it restarted while sending this one." With no place to keep
  the id (a checkout's CLI, no app/ folder), no id is sent and the old words stand; those arms now run in such a home.

## Decided, rejected
- The id lives on the sender's computer, keyed by the message, not printed for the agent to copy back: an agent that
  repeats the command gets the right id without knowing about it. Rejected: a --send-id flag (one more thing to get
  wrong), and deriving the id from the text alone (a deliberate repeat a day later would be silently dropped).
- A board that answers lets the id go, so the same words later are a new message, as before.
- Slice 2 (not here): `kosmos msg --status` by send id, so "cannot tell yet" can be settled by a command.

## Weakest premise
One copy holds when the first send's row was written. If Kosmos stops while typing the first copy, before the row is
written, a repeat is delivered again; the sentence says so ("unless it restarted while sending this one").

## Slice 2 folded in (2026-12-01 14:50)
Decided: slice 2 (`kosmos msg --status <send id>`) goes on this branch, not a stacked one, because slice 1's review had
not started: one review, one validation, one CI run. engine/msgstatus.status resolves a 32-hex send id among the
ASKER's own rows (newest wins: a repeat is kept once unless the board restarted mid-send); none found says "has not
arrived (or is still being sent). Sending it again is safe", the same refusal for another agent's id as for an unused
one. The found sentence starts "Send id X is message mN." Both CLIs accept the id and the give-up sentence now points at
the command. Mutants red: drop the asker check, take the oldest row, drop the prefix, bash length 31.
Weakest premise: "still being sent" covers a send the board has not finished appending; a send id checked in that
window reads as not arrived, and the agent's resend is then deduplicated by the board, so it costs nothing.

## Review round 1 (opus, 2026-12-01 14:57): no blocker, three should-fix and a nit, all fixed
1. A repeat of a kept copy (agent out of usage) after it was TYPED went as a second copy: the id fold skipped held rows,
   and the kept-copy folds only see the queue or five minutes. Now a held row with a held-delivered row answers with
   that delivery at any age; one never typed still goes as new. Test + mutant red.
2. The outbox drain dropped send_id, so a message kept on a wrongWorld answer lost its id. deliverMsg now passes it
   (sendIdOk drops a malformed one). Pinned by a source test (this board runs dry, so a drain cannot place a msg).
3. Mac: with no agent token, every pane hashed to the same pending file, so two agents sending the same words shared
   one id and the second's answer deleted the first's. The key now carries the pane. Test + mutant red.
4. nit: Windows added send_id after the size check; moved before it, as the Mac.
Weakest premise: fix 2 is pinned by source, not run; the fold it feeds is run by engine/messages.test.js.

## Review round 2 (opus, 2026-12-01 15:07): converged, nits only, all accepted
1. A pending file written before a size refusal or an unreachable exit is left until its one-day expiry: clutter, and
   a smaller rewrite hashes to another key, so it never misleads.
2. On a wrongWorld answer the id is kept, so the same words to the same name within a day fold into the drained copy.
   Kept on purpose: the agent was told the message is KEPT, not delivered, and its likely next move is to send it
   again; folding that is the point. Rejected: dropping the id there (the repeat would become a second copy once
   drained). Weakest premise: a deliberate same-words repeat inside a day is rare.
3. A repeat answered by send id does not carry `unsubmitted`, as #4580's five-minute fold already does not. Left for
   both together, not here.
