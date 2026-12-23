# kosmos#11756: iPhone Talk, a send that fails during a reply reading comes back Not sent

Follow-up to #11730 (merged as #11737): the MINOR left at its review cap (card comment 7965517801).

## Problem
`Talk.finishedSpeaking()`, plain reply branch: when a reply reading ends, Talk sets `.waiting` and calls `listen()`.
That rebases `startBox` onto whatever is in the box. If a send failed during the reading, its words are back in the
box, so they become the baseline. The bar never says Not sent, and a later Cancel cannot drop them.
Every other phase already catches a failed send: waiting (`boxChanged`), the ask and its reading, and a card.

## Change
End of a reply reading: `phase = Talk.progressReturn(.waiting, box: box(), lastSent: lastSent)`. That is the pure
rule the other phases use, and it is already logic-tested (talk/main.swift lines 124-128). For `.notSent`, `listen()` is
not called (the existing `phase == .waiting` guard), so `startBox` keeps its pre-send value, and `cancelSend()` puts the
box back to the draft from before the microphone opened.

## Rejected
Saving the box before the send in `go()` (the card's first idea). It adds a second record next to `lastSent`, which
the other phases already rely on.

## Tests
- ios/LogicTests/run-talk.sh: 102/102 (the rule is unchanged and covered).
- The 40 ios*/server.ios*/web.ios*/web.*-ios-parity-* node files: 235/235.
- The simulator build and UI tests are CI's (iPhone UI line). Talk cannot start in the simulator, so there is no UI test of this path.

## Weakest premise
That `box() == lastSent` after a reply reading only ever means a failed send came back. The same holds in `.waiting`
and the ask, where review accepted it; a person retyping exactly the words they just sent during a reading would also
read as Not sent, and Send or Cancel recovers from that.
