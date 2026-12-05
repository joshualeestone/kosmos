# heldlook-9577: the iPhone update card on a held offer, seen in a simulator and kept as a check

Card: kosmos#9577. The fix itself is PR #9579 (merged 12-02, TestFlight 79). This branch adds the look.

## Why

A board that may not update the install it runs from sends `updateManual: { version, held }` (#9560). PR #9579 taught
the iPhone's `Updates.card()` that shape, with logic tests. Nobody had seen the native card draw it, and a look made
once by hand proves nothing the next time the view changes.

## The change

- `ios/Kosmos/UpdatesLogic.swift`: `sampleHeldStatus`, the sample computer with a held offer. The held sentence is
  engine/update.js's `UNKNOWN_BOARD_NO_UPDATE`, word for word. `sampleStatus(held:)` picks between the two.
- `ios/Kosmos/UpdatesView.swift`: a sample build reads `KOSMOS_SAMPLE_UPDATE`, inside `#if DEBUG`; `held` loads that
  state. Only the sample path; a real board's requests are untouched.
- `ios/KosmosUITests/UpdatesUITests.swift`: `testAHeldOfferSaysWhyAndOffersNoInstall`. Opens Settings, Updates;
  reads "Version 0.8.22 is out." plus the board's reason; the button is "Check for Update"; pressing it asks nothing
  about installing and the sentence is still there.
- `ios/LogicTests/updates/main.swift` (review round 1): a real check's answer. `Updates.checked` given
  `manual: { version, held }` keeps the held card with asked true; given `manual: null` it reads Up to date (the
  control). Before this no test sent a held offer through the check path.
- `ios/tools/ui-sample.sh`: the class's count goes from 1 to 2 (the count is what proves a run).

## Control

`testUpdatesRowOpensTheNativeCard`, same screen with no flag, reads "Version 0.8.22 is ready." So the flag, not the
screen, produces the held sentence.

## Rejected

A throwaway board with no board.pid reached from the simulator: it needs a production sign-in for a board behind the
current version, and is seen once.

## What the UI test does not prove

That the sentence survives a real check. A sample build's check asks no board and changes nothing on a held state, so
a tap that never landed looks the same as one that did. The first version of the test claimed "never Up to date after
a check" in its name; review round 1 showed it could not go red for that, so the name and comments now say what it
sees, and the check path is held by the two new logic checks.

## Weakest premise

The sample bytes come from a constant in the app, parsed by the same `Updates.state` and drawn by the same view as a
board's answer. A board sending the held offer in another shape is not caught here; the logic and engine tests hold
that side. If engine/update.js rewords the sentence, this test still passes on the old words: it checks the card, not
the board's wording.

## Proof

In the proof file: the simulator run on the fleet Mac (2 of 2), the two screenshots looked at, and a mutation (the
held arm removed from `card()` turns the new test red).
