# kosmos#11756: iPhone Talk, a send that fails during a reply reading comes back Not sent

Follow-up to #11730 (merged as #11737): the MINOR left at its review cap (card comment 7965517801).

## Problem
`Talk.finishedSpeaking()`, plain reply branch: when a reply reading ends, Talk sets `.waiting` and calls `listen()`.
That rebases `startBox` onto whatever is in the box. If a send failed during the reading, its words are back in the
box, so they become the baseline. The bar never says Not sent, and a later Cancel cannot drop them.
Waiting (`boxChanged`), the progress ask and its reading, and a card already catch a failed send.

## Change
- `boxChanged`, plain reply reading: latch `replyFailed` the moment the box changes to the last sent words
  (`Talk.replyFailed`, the same change rule as the ask's `failedSendCameBack`). A later edit cannot clear it.
- The reading starts: `replyFrom = phase; replyFailed = false`.
- The reading ends: `replyFailed ? .notSent : .waiting`. For Not sent, `listen()` is not called, so `startBox` is not
  rebased onto the failed words, and Cancel puts the box back to `startBox`: the draft from before the send when the
  reading started from waiting, the baseline of the later turn when it started from listening.
- `cancelSend()`: clears `choseWait` (as `go()` does), then `rowsChanged(rows)` before opening the microphone, so a reply that came meanwhile is read (Not sent
  holds replies back; Send already re-read them, Cancel did not).

Review round 1 found the first version (a check only at the end of the reading) let a later edit hide the failure, and
that a draft which already matched an earlier send read as Not sent. Latching on a change fixes both.

## Rejected
Saving the box before the send in `go()` (the card's first idea). It adds a second record next to `lastSent`, which
the other phases already rely on.

## Tests
- ios/LogicTests/run-talk.sh: 106/106. The new `Talk.replyFailed` checks fail with the latch removed (mutant: 1 of 106).
- The 40 ios*/server.ios*/web.ios*/web.*-ios-parity-* node files: 235/235.
- The simulator build and UI tests are CI's (iPhone UI line). Talk cannot start in the simulator, so there is no UI test of this path.

## Weakest premise
That the box changing to exactly the last sent words during a reply reading only means a failed send came back. The same
rule holds in waiting and in the ask. A person retyping exactly the words they just sent would also read as Not sent;
Send or Cancel recovers. Review round 2 named one more route to that: Cancel restores a draft equal to the last send
and a reply starts reading before the change arrives. Left as it is (same recovery). The state machine itself has no unit harness: the wiring in Talk.swift is checked by reading.
