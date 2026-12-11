# kosmos#10404: TextSizeUITests reaches an older message without flinging past it

## Finished looks like
`testAChatOpenedAgainAfterASizeChangeDrawsAtTheNewSize` reaches messages 252 and 230 without a move that can carry the list
past them, so it does not fail "an older message could not be reached" because a fling overshot the message.

## The defect (from the card's frame reads)
`height(app, n)` called `app.swipeDown()` until message n was hittable. A swipe is a fling, whose distance depends on
the runner's speed. On a slow runner the first fling carried the list about ten messages past 252, and the loop only
ever went further toward older messages, so 252 (and then 230) was never hittable at a check.

## Call made
`height` moves the list with slow drags of at most a third of the screen (the press-then-drag the same file already
uses in testTheRowSettlesAtTheNearestPlaceAndThenHolds), never a fling. Once the message has a frame, the drag is
aimed by it, toward the screen's middle. While it has never had one, each drag goes toward older messages; if it had
one and loses it, the next drag goes toward the side it was last on. A row within 20 points of the middle but not
hittable gets a half-second wait and a second look, not a drag. On failure the helper prints the last frame it saw.

15 passes at most per message (a pass drags, or waits near the middle); the loop stops at the first pass that
finds the message hittable. 252 is next to the opening place and 230 is about 22 single-line messages above 252,
which is about 5 drags of a third of a screen (an estimate, not measured). The card's runs were cancelled at the
job's 75-minute limit, so the cap is kept low: a failing call costs at most 15 passes of roughly 3 to 6 s.

## Rejected
- Swiping back up after an overshoot while keeping flings: the fling distance is still unbounded, so the search can
  oscillate past the message.
- Reading every visible message's number to pick a direction: a query per row on each step, on a runner already
  near the 75-minute job limit.
- Raising the swipe count: the card shows the extra swipes only go further from the message.

## Weakest premise
That a third of the screen is a short enough step that the chat list has message n in its tree (so its snapshot has a
non-empty frame) before the list moves past it. Rows on screen are in the tree and a step overlaps the last view by two thirds,
but this is reasoned, not measured on a slow runner. If it fails, the test fails with the same message as before, not
a wrong pass.

## What would change my mind
A CI run where the test still fails "an older message could not be reached" with the new helper.

## Verification
Before Splinter's standing rule (12-09 05:14: no simulator on the fleet Mac), the first version passed the test alone
3 of 3 on a fresh iOS 27 simulator here (about 200 s each); a forced-overshoot A/B run was withdrawn unfinished when
the rule was posted. From then on: CI only, the ios workflow's "ui tests (sample board) 2/2" job on the hosted Macs,
in the UI line. The review-round guards (a row with an empty frame is treated as not found; a row at the middle
gets a wait, not a drag; the frame comes from one snapshot per pass) are not run locally.
