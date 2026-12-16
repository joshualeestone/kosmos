# bounceland-11220: a message landing in a pull's bounce back keeps the chat at its newest (kosmos#11220)

## Finished looks like
On an iPhone chat at its newest message, a pull past the end that lets go and bounces back, with a message landing during
that bounce, comes to rest with the new message wholly above the box, and the list counts the reader at the newest
(atEnd, which is what makes later messages follow; the test checks where the message rests, not a second message). A UI test
lands the message in the bounce on purpose (not by timing), checks the list says it landed there, and fails with the fix
switched off (its control arm).

## Cause (from the card's recording and ChatList.swift)
- kosmos#8221 slice 9 keeps a pull's distance past the end when rows land while the finger is down (`isTracking ||
  isDragging`). After the finger lifts, the list bounces back on its own (EndPullDriver writes no inset or offset).
- Rows landing during that bounce grow the content under it. The bounce was headed for the old end; it comes to rest
  there, one message short of the new end. `scrolled()` then reads "at the end" against the new end, finds it more than
  `endSlack` (40 pt) short, sets atEnd false, and the list stops following ("New messages" for later ones).

## The change (ios/Kosmos/ChatList.swift)
- `releasedToEnd`: set in `scrollViewWillEndDragging` when the reader is counted at the end and UIKit's own target for the
  release is the end: a pull past the end bouncing back, or a flick from within the 40 pt slack down to the end (a release
  that carries on up into the chat has another target and is not one). Cleared at that scroll's deceleration or drag end,
  at a new drag, when a scroll with no finger opens, and by a jump to the newest or a go-to.
- `landedInBounce`: set in `apply()` when rows change while `releasedToEnd` and the list is decelerating.
- While it is set and the list is still decelerating, its frames keep the reader counted at the end
  (`scrollViewDidScroll`), so the chat is not told "not at the end" mid-motion. When the motion ends (`scrolled`,
  "deceleration") the reader is counted at the end and put at the new end (`pin()`).

## Test (ios/KosmosUITests/EndPullUITests.swift)
- Debug-only `KOSMOS_SAMPLE_BOUNCELAND=1`: the list calls the chat as the finger lets go past the end; the chat adds one
  tall sample message (300 pt, far over the 40 pt slack). That the row lands while the list is still decelerating is not
  assumed: the list reports it (the CONTROL below). The list reports through the existing sample report (`sample-a11y-scroll`) whether rows landed in the bounce and whether the
  reader is at the end.
- Test: CONTROL the report says rows landed in the bounce; the sample message's bottom is at or above the box's top. The
  report's "at end" is not asserted here: with the fix on and rows landed, the list sets it itself, so it could not fail.
- Control arm `KOSMOS_SAMPLE_NOBOUNCEKEEP=1` (the list as before): rows still land in the bounce (CONTROL), and the
  message rests below the box's top, at end false. So the check above can fail.
- Runs on hosted Macs (no simulator on the fleet Mac), via the PR's iPhone CI.

## Accepted limits
- A slow release from within the slack (a reader up to 40 pt above the end, counted at the newest, letting go with little
  or no speed so UIKit's target is the end) takes the same path: a message landing in that glide also ends at the new end.
  That is intended, since such a reader is counted at the newest.
- A flick from higher up in the chat (the reader not counted at the end) is not covered, even if it would have reached
  the end: it starts as a reader's scroll, and a landing there is told by the capsule as before.
- The deterministic test covers the pull's bounce only; the flick from within the slack takes the same code path but has
  no test of its own.
- The move to the new end at the motion's end is a jump of about one message (more if the content grew under a fast
  bounce and it carried further), as a landing at rest already is (pin).
- The existing timing-based test stays as it is; the new one is the deterministic one.

## Rejected
- Writing the offset mid-bounce to keep the overscroll past the new end (as the slice 9 pull does): ChatList's own notes
  say writing the offset can end a fling or its bounce without the end being reported, which would leave the list resting
  past its end. Deciding at the reported end needs no such write.
- Keeping atEnd true for every bounce from past the end, landing or not: no behaviour change is needed without a landing.

## Weakest premise
That UIKit's bounce, released past the end with the finger held still, targets the end and does not carry on into the
chat. The `targetContentOffset >= end` condition checks it per release instead of assuming it; if a hosted Mac shows the
report "rows landed in the bounce false" on the deterministic test, this premise (or the state-change timing) is wrong.

## What would change my mind
The control arm resting at the end without the fix (UIKit re-aiming the bounce at the new end by itself): then the
card's failure has another cause and this change is not the fix.
