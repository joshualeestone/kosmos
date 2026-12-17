# swipedrag-11267: the viewer's page is turned by a drag, not a flick, in the two UI tests that turn it

Card: kosmos#11267 (merged as #11286, needs-release). Owner: Renet Tilley.

## Problem
main's full iPhone run at the merge (19e00064a6, run 49907550373) went red on `DesignShotsUITests.testAMessagesFilesSwiped`, both tries: "a swipe did not go to 3 of 5". The same test passed in 76 s on the pull request's head (9b2ff7fb80, run 49873013123); between the two trees only Tasks code differs (#11284), nothing near the viewer. The design shots show the viewer open at "2 of 5" in both failed passes, and one pass (light, try 1) reached "3 of 5": one of the three passes that got that far. So the page sometimes did not turn. Every iPhone run on main since then skipped the tests ("tested green on its pull request"), so nothing has run it again.

The app reads Quick Look's page index every 0.25 s (ChatFiles.swift redrawIfCome), so a turned page always updates the label. What did not happen was the turn: XCUITest's `swipeLeft()` is a short, fast flick, and Quick Look let it go by.

## Change (tests only)
- `ios/KosmosUITests/QuickLookPage.swift`: `next`/`previous` put a finger down at 85% (15%) of the width, mid-height, and draw it to 15% (85%) at the default speed. That is closer to what a person does.
- `DesignShotsUITests.testAMessagesFilesSwiped` and `WebFileUITests` use it. WebFile's two flicks right become two drags, with "2 of 5" asserted between them, so each drag is checked to move one page.
- No retry: a page that does not turn on one drag still fails.

## Weakest premise
That the flick, not the app, is the cause. Evidence: the same code passed on its PR, passed one of three passes on main, on the same runner image (20261207.0551.1, so the same Xcode and simulator runtime as the PR's run), and the label is driven by a timer on Quick Look's own index. If the new drag still fails on CI, the cause is in the app or Quick Look, and this is reverted and looked at again.

**What this gives up:** a drag is more forgiving than a quick flick. If the app ever breaks a person's quick flick, these two tests will not see it, so a later flick failure must not be put down to the test again.

## Review 1 (opus): no BLOCKER
- W runtimes of the two runs: CHECKED, the same runner image on both.
- W a drag is more forgiving than a flick: SAID above.
- NITs: the pass count (one of three), WebFile's control that a neighbour's place is not shown, DesignShots' message. All fixed.

## Tests
The PR's own iPhone run runs both tests (this ios tree changes). Node tests that read the UI test folder: 21 of 21.

## Review 2 (sonnet): no BLOCKER, no WARNING
- NITs (comment wording only: a long comment line in QuickLookPage.swift, "Review 1:" in a WebFile comment, "only ever means"): left, so no line lands after the last review.
