# replypushflake-10847: the held-for-the-Mac fixture no longer depends on runner speed

## The flake
server.replypush-10847.test.js, "a reply held for a Mac never replaces a newer one, nor buzzes after it", failed once on Windows shard 2 (a PR run, 12-12): "fixture: a reply was not held for the Mac". The held list had Kai's reply 1.3 s after Ada's. It passed on 9 other Windows runs, main included.

## Cause
macLeft() marked the Mac in use 19 s ago, so it stayed "in use" for 1 more second of real time. The two replies meant to be held for it come one after another; on a slow runner the second came after that second ran out, was not held, and buzzed at once.

## The change (test only)
- macLeft() leaves 10 s of "in use" instead of 1 (written from MAC_IN_USE_FRESH_MS), room for a stall of up to 10 s between the two held replies.
- macGone() ends "in use" explicitly (last seen twice MAC_IN_USE_FRESH_MS ago), called right after the held replies, where the old fixture relied on the second running out during the following wait(1200).
- Both scenarios of the test call it; the waits and hold lengths are unchanged, so the ordering each scenario checks is the same.

## Measured
- A 1.5 s pause planted between the two held replies: main's file fails with the flake's exact message; this branch passes.
- With macGone() removed from this branch, the test fails at "fixture: the Mac still counted as in use": the new helper is what ends it.
- The whole file: 10 of 10 pass.

## Weakest premise
That the Windows failure was only this race. The log shows exactly the second reply 1.3 s later, which this explains; another cause would show something else.

## Review 1 (sonnet, blind): no blocker
- NIT taken: a second race in scenario 1. Ada's held reply was released after 2.2 s while her third reply comes at about 1.2 s, so a stall over 1 s would release it first. The hold is now 3.2 s: 2 s of margin, and still inside the 4 s window, so the scenario checks the same order. Scenario 2 already had about 2.6 s.
- WARNING taken: the test's finally resets the Mac, so a failure inside it cannot leave 10 s of "in use" behind (beforeEach also resets it).
- NITs taken: macLeft is written from MAC_IN_USE_FRESH_MS; this plan says "10 s", not "any runner".
