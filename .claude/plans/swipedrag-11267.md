# swipedrag-11267: the viewer's page is turned by a drag, not a flick, in the two UI tests that turn it

Card: kosmos#11267 (merged as #11286, needs-release). Owner: Renet Tilley.

## Problem
main's full iPhone run at the merge (19e00064a6, run 49907550373) went red on `DesignShotsUITests.testAMessagesFilesSwiped`, both tries: "a swipe did not go to 3 of 5". The same test passed in 76 s on the pull request's head (9b2ff7fb80, run 49873013123); between the two trees only Tasks code differs (#11284), nothing near the viewer. The design shots show the viewer open at "2 of 5" in both failed passes, and one pass (light, try 1) reached "3 of 5". So the page sometimes did not turn. Every iPhone run on main since then skipped the tests ("tested green on its pull request"), so nothing has run it again.

The app reads Quick Look's page index every 0.25 s (ChatFiles.swift redrawIfCome), so a turned page always updates the label. What did not happen was the turn: XCUITest's `swipeLeft()` is a short, fast flick, and Quick Look let it go by.

## Change (tests only)
- `ios/KosmosUITests/QuickLookPage.swift`: `next`/`previous` put a finger down at 85% (15%) of the width, mid-height, and draw it to 15% (85%) at the default speed. That is closer to what a person does.
- `DesignShotsUITests.testAMessagesFilesSwiped` and `WebFileUITests` use it. WebFile's two flicks right become two drags, with "2 of 5" asserted between them, so each drag is checked to move one page.
- No retry: a page that does not turn on one drag still fails.

## Weakest premise
That the flick, not the app, is the cause. Evidence: the same code passed on its PR, passed one of four passes on main, and the label is driven by a timer on Quick Look's own index. If the new drag still fails on CI, the cause is in the app or Quick Look, and this is reverted and looked at again.

## Tests
The PR's own iPhone run runs both tests (this ios tree changes). Node tests that read the UI test folder: 21 of 21.
