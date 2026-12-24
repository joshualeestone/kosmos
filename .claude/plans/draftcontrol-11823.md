# draftcontrol-11823: UnsentDraftUITests' on-screen control misread a band that was on the screen

Card: kosmos#11823 (reopened 12-24). #11824 made testDismissTakesTheDraftAway wait for the band to be on, then off, the screen,
polling onScreen from an XCTNSPredicateExpectation block. In run 51665085816 (PR #11826's pool run, ui tests 1/2) both attempts
failed the control "the draft's band is not on the screen before the dismiss", while the attempt's recording shows the band fully
on the screen from about 5 s to past 30 s. #11826 does not touch the chat.

## Finished looks like
- The control and the leave wait poll onScreen in plain code (as DuoPanesUITests' holds), not from a predicate block.
- A failure names what the read saw (exists, the snapshot's frame or its error, the app's frame), so a further red is diagnosable.
- Green on ios.yml's sample-board job on this branch.

## Rejected
- Dropping the control: it is what proves the band was there before the tap.
- Retrying the run until green: the pool would take a check that misreads the screen.

## Weakest premise
That the predicate block is what read false. The cause is not proven; if it reds again, the new message says which read failed.
