# textsizefast-10924: the text-size chat test stops searching the chat twice a look, and stops looping after it is done

## The problem (kosmos#10924)
TextSizeUITests.testAChatOpenedAgainAfterASizeChangeDrawsAtTheNewSize took 267 to 412 s against the 420 s per-test limit, and timed out on main and on PR #10806.

## Measured, from the timed-out run's own test result (run 48999223147, ui-result artifact, xcresulttool; no simulator)
401 s before it was stopped: message lookups 132 s (39 x about 3.4 s), other 95 s, Text size stepper checks 56 s (69), drags 38 s, a navigation-bar wait 32.5 s (3 x the full 10 s), swipes 26 s, launches 21 s.

## The change (test only, ios/KosmosUITests/TextSizeUITests.swift)
1. height(): one snapshot of the message a pass, where it asked isHittable and then took a snapshot (two searches of a 260-message chat). A row drawn wholly in the middle band (the window less 20% top and bottom) is clear of the bars, so that snapshot says it is reached and gives its height. The sample chat's messages are one line each.
2. inSettings(): looks for the list before a navigation bar, which Settings does not show.
3. untilDone(): every `for _ in 0..<n where !cond` in this file (5) becomes a loop that stops when cond is true. A Swift `where` filters each pass and never ends the loop, so the condition was asked on every remaining pass.

## Not changed
The test's assertions and what it measures. The same `for ... where` shape is in about 60 more places in the UI tests; a separate card, not this one.

## Weakest premise
That the middle band is a fair stand-in for isHittable for these rows. It is stricter (a row near an edge is not taken; the loop drags it toward the middle, as before), so the risk is more passes, not a wrong height. Only the PR's iPhone UI run can show the new time.
