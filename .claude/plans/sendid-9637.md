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
- The words on giving up, when the id is kept: "Kosmos was slow to answer and we stopped waiting, so this computer
  cannot tell yet whether the message was delivered. Its send id is <id>. Sending the same message again is safe:
  Kosmos keeps one copy of a send id." With no place to keep the id (no installed Kosmos), the old words stand.

## Weakest premise
The one copy holds when the first send's row was written. If Kosmos stops while it is typing the first copy and before
the row is written, a repeat is delivered again. The words say "safe" without that clause; it is a narrow window (the
row is written right after delivery), and saying it would make every give-up read as doubtful.
