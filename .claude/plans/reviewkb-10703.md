# reviewkb-10703 (kosmos#10703): the rating ask's keyboard flag resets on a background

## Decision
- Item 1: `phase(.background)` sets `keyboardUp = false`. A return that really is typing sets it again from the show
  notification. Cost, corrected in review 1 (the card said "never a wrong one", which is not so): if iOS restores the
  keyboard on a return with no show notification, one ask could open over it. Taken on purpose: the stuck flag it
  replaces refused every ask until the next keyboard hide notification, which may never come (review 2's correction
  of "every later one").
- Item 2 needs nothing: on main (after #10931 merged) `reviewSettingUp` and `reviewFailing` already sit above the
  startTab comment, under their own comment (ContentView.swift 73 to 76).

## Test
ReviewAsker needs UIKit, so the Mac logic runner (run-review.sh) cannot compile it. Its background case is read from
the source folder the runner is given (KOSMOS_REVIEW_SRC, else this checkout), `//` comments cut, trailing ones too: the case is
found and is the code that sets inFront (controls), and the reset is in it. Review 1 dropped an order check (reset
after inFront): the same line cancels the wait, so the order guarded nothing.

## Not built (the card records them, unchanged)
- A Mac test of the ReviewAsker wiring.
- A log line when a Debug run with a KOSMOS_ launch setting never asks.

## Weakest premise
That iOS really can background with no keyboard hide notification; the card states it from review, not a measurement.
If it never happens, the reset is a no-op. The same premise on the way back (a restored keyboard, no show
notification) is the one way it asks wrongly: once, over the keyboard.

## Iterations
1. Opus: no blocker. Taken: the "never a wrong one" claim was false (a silent keyboard return can now be asked over, once), corrected in the plan and the comment; the source check reads the runner's folder, so `run-review.sh <broken copy>` catches a mutant, and skips comment lines; the order check guarded nothing and is dropped.
2. Sonnet: no blocker. Taken: the stuck flag refused asks only until the next hide notification, not "every later" one; said so. The check cuts trailing comments too and matches the whole word. Kept: the reset belongs at the background (at the return it would erase a show notification posted on the way back).
3. Opus: no blocker, no warning. Taken (wording): the check's comment and message say "`//` comments cut" (a /* */ comment or dead code can still pass, which a source check cannot exclude); the regex accepts `keyboardUp=false`; the runner's header names both files; this plan's Test section matches review 2.
