# textsizefast-10924: the text-size chat test stops searching the chat twice a look, and stops looping after it is done

## The problem (kosmos#10924)
TextSizeUITests.testAChatOpenedAgainAfterASizeChangeDrawsAtTheNewSize took 267 to 412 s against the 420 s per-test limit, and timed out on main and on PR #10806.

## Measured, from the timed-out run's own test result (run 48999223147, ui-result artifact, xcresulttool; no simulator)
401 s before it was stopped: message lookups 132 s (39 x about 3.4 s), other 95 s, Text size stepper checks 56 s (69), drags 38 s, a navigation-bar wait 32.5 s (3 x the full 10 s), swipes 26 s, launches 21 s.

## The change (test only, ios/KosmosUITests/TextSizeUITests.swift)
1. height(): one snapshot of the message a pass, where it asked isHittable and then took a snapshot (two searches of a 260-message chat). A row drawn wholly in the middle band (the window less 20% top and bottom) is clear of the bars, so that snapshot says it is reached and gives its height. The sample chat's messages are one line each.
2. inSettings(): waits for the Settings account row (or the Text size row), where it waited 10 s for a navigation bar Settings does not show.
3. untilDone(): every `for _ in 0..<n where !cond` in this file (5) becomes a loop that stops when cond is true. A Swift `where` filters each pass and never ends the loop, so the condition was asked on every remaining pass.

## Not changed
The test's assertions and what it measures. The same `for ... where` shape is in about 60 more places in the UI tests; a separate card, not this one.

## Weakest premise
That the middle band is a fair stand-in for isHittable for these rows. A row near an edge is not taken (the loop drags it toward the middle, as before), so the risk is more passes, not a wrong height. Only the PR's iPhone UI run can show the new time.

## Review 1 (opus, blind): no blocker
- WARNING taken: waiting for any list could match the Agents list before Settings drew; it now waits for the account row, which only Settings has.
- WARNING kept, written here: untilDone stops at the first yes, where the old loop would swipe again if the row went back to not hittable. XCUITest waits for the app to settle after each swipe, so a row that is hittable for a moment mid-swipe is unlikely; if it happens the assert after the loop says so.
- NIT taken: the middle band is not strictly stricter than isHittable (a row under a floating control could be in the band); only the frame's height is used, so it cannot change a result.
