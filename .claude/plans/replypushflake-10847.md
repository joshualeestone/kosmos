# replypushflake-10847: the held-for-the-Mac fixture no longer depends on runner speed

## The flake
server.replypush-10847.test.js, "a reply held for a Mac never replaces a newer one, nor buzzes after it", failed once on Windows shard 2 (a PR run, 12-12): "fixture: a reply was not held for the Mac". The held list had Kai's reply 1.3 s after Ada's. It passed on 9 other Windows runs, main included.

## Cause
macLeft() marked the Mac in use 19 s ago, so it stayed "in use" for 1 more second of real time. The two replies meant to be held for it come one after another; on a slow runner the second came after that second ran out, was not held, and buzzed at once.

## The change (test only)
- macLeft() leaves 10 s of "in use" instead of 1 (written from MAC_IN_USE_FRESH_MS): the held replies must all be made within those 10 s, in total.
- macGone() ends "in use" explicitly (last seen twice MAC_IN_USE_FRESH_MS ago), called right after the held replies, where the old fixture relied on the second running out during the following wait(1200).
- Both scenarios of the test call it. Both scenarios' hold, window and last wait were lengthened in review (below). Each scenario checks the same order as before.

## Measured
- A 1.5 s pause planted between the two held replies: main's file fails with the flake's exact message; this branch passes.
- With macGone() removed from this branch, the test fails at "fixture: the Mac still counted as in use": the new helper is what ends it.
- The whole file: its 10 tests pass, in each of 5 runs in a row (after review 2).

## Weakest premise
That the Windows failure was only this race. The log shows exactly the second reply 1.3 s later, which this explains; another cause would show something else.

## Review 1 (sonnet, blind): no blocker
- NIT taken: a second race in scenario 1. Ada's held reply was released after 2.2 s while her third reply comes at about 1.2 s, so a stall over 1 s would release it first. The hold is now 3.2 s: 2 s of margin, and still inside the 4 s window, so the scenario checks the same order. Scenario 2 already had about 2.6 s.
- WARNING taken: the test's finally resets the Mac, so a failure inside it cannot leave 10 s of "in use" behind (beforeEach also resets it).
- NITs taken: macLeft is written from MAC_IN_USE_FRESH_MS; this plan says "10 s", not "any runner".

## Review 2 (opus, blind, whole branch): no blocker
- WARNING taken: review 1's 3.2 s hold left only 0.8 s before the 4 s window ended, so a stall there would silently turn scenario 1 into scenario 2's case (still green, less covered). The window is now 5 s (1.8 s margin, as before the branch), and the last wait 5300 ms so the check still comes 1.5 s after the gathered reply goes.
- WARNING taken: this plan no longer says the hold lengths are unchanged.
- NITs taken: the comment says "in use" is set by the test (the hold and the window still run on real time); the run count is stated.
- NIT left: scenario 2's last check runs about 600 ms after the held reply's release. That predates this branch and cannot cause a flake; a late timer could only hide a bug, so it is noted, not changed.

## Review 3 (sonnet, blind, whole branch): no blocker
- WARNING taken (it predates this branch, but it is this card's kind of failure): scenario 2's 3 s window left Six only 1.8 s, so a stall would send it at once, green but no longer the "gathered, then the hold ends after the window" case. The window is now 4 s (2.8 s to spare), the hold 4.8 s (still after the window), and the last wait 4.6 s (about 1 s after the release, where it was 0.6 s).
- NIT taken: the 10 s of "in use" is a total for the held replies, not a gap between two; the bullet says so.
- NIT left: none of scenario 1's remaining margins is under 1.5 s; a stall over 2 s before Ada's third reply would test a different case, accepted.

## Review 4 (opus, blind, whole branch): converged
- No blocker, no warning. NIT taken: the scenario 1 hold comment says "about 1.8 s", since the window is counted from the first reply.
