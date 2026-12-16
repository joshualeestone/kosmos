# bounceland-11220: a message landing in a pull's bounce back keeps the chat at its newest (kosmos#11220)

## Finished looks like
On an iPhone chat at its newest message, a pull past the end that lets go and bounces back, with a message landing during
that bounce, comes to rest with the new message wholly above the box, and the list counts the reader at the newest
(atEnd, which is what makes later messages follow; the test checks that flag, it lands no second message). A UI test
lands the message in the bounce on purpose (not by timing), checks the list says it landed there, and fails with the fix
switched off (its control arm).

## Cause (from the card's recording and ChatList.swift)
- kosmos#8221 slice 9 keeps a pull's distance past the end when rows land while the finger is down (`isTracking ||
  isDragging`). After the finger lifts, the list bounces back on its own (EndPullDriver writes no inset or offset).
- Rows landing during that bounce grow the content under it. The bounce was headed for the old end; it comes to rest
  there, one message short of the new end. `scrolled()` then reads "at the end" against the new end, finds it more than
  `endSlack` (40 pt) short, sets atEnd false, and the list stops following ("New messages" for later ones).

## The change (ios/Kosmos/ChatList.swift)
- `releasedPastEnd`: set in `scrollViewWillEndDragging` when the reader is at the end, the list is past its end and UIKit's
  own target is the end (a release that carries on into the chat is not one). Cleared at that scroll's end, at a new drag,
  and by a jump to the newest.
- `landedInBounce`: set in `apply()` when rows change while `releasedPastEnd` and the list is decelerating.
- While it is set, the bounce's frames keep the reader counted at the end (`scrollViewDidScroll`), so the chat is not told
  "not at the end" mid-bounce. When the bounce ends (`scrolled`, "deceleration") the reader is counted at the end and put
  at the new end (`pin()`).

## Test (ios/KosmosUITests/EndPullUITests.swift)
- Debug-only `KOSMOS_SAMPLE_BOUNCELAND=1`: the list calls the chat as the finger lets go past the end; the chat adds one
  tall sample message (300 pt, far over the 40 pt slack). The state change is made inside the pan's end, so the update
  that adds the row runs at the end of that run-loop turn, after deceleration has begun and before its first frame. The
  list reports through the existing sample report (`sample-a11y-scroll`) whether rows landed in the bounce and whether the
  reader is at the end.
- Test: CONTROL the report says rows landed in the bounce; the sample message's bottom is at or above the box's top; the
  report says at end true.
- Control arm `KOSMOS_SAMPLE_NOBOUNCEKEEP=1` (the list as before): rows still land in the bounce (CONTROL), and the
  message rests below the box's top, at end false. So the check above can fail.
- Runs on hosted Macs (no simulator on the fleet Mac), via the PR's iPhone CI.

## Accepted limits
- A message landing in a fling's deceleration that did not start past the end (a flick down toward the newest that stops
  short of the end) is not covered: the reader was never at the end there. Only the pull's bounce is.
- The move to the new end at the bounce's end is a jump of up to one message, as a landing at rest already is (pin).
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
