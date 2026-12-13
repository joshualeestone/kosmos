# gaptest-10986: pin the room above the number pad (kosmos#10986)

## What is measured

PR #10987 (merged as a233c8052a) put 12 pt of padding under the Send again / Sign in row, inside the view the
scroll aims at. On CI's iPhone 17e on iOS 26.5, ios run 49081566702, the on-its-side test printed
`boxes 98-155; Send again ends 218; pad 226; Back bar ends 32`. That is 8 pt of room. The PR's run before the padding
(ios run 49064390618, head c6554d1b45) failed at 230 against 226, so the padding moved the row exactly 12 pt. On its side the pad XCTest reports and the pad
as drawn agree (measured on iOS 27.0 locally), so this test can see the room.

## The change

`assertRowAbovePad` takes a `gap` (default 0, the old "not under the pad" check, unchanged for the upright
callers). The on-its-side test asks for 6 pt: CI measured 8, and 6 leaves 2 pt for a pad a little taller on
another runner image without calling a real loss of the room a pass.

Rejected:
- Asking for the full 8: a 1 pt rounding or runner change would go red with nothing wrong.
- Pinning the gap upright: XCTest's pad frame sits about 17 pt below the drawn pad upright (iOS 27.0), and the
  offset is per iOS version, so any number written here would be a guess. Reasoned, not measured: the padding
  moves the row the same 12 pt upright, where it was flush with the drawn pad before.

## Left on kosmos#10986

- The gap upright, which needs a screenshot read, not a frame. Green CI runs do not upload screenshots.
- The turn trigger (`.onChange(of: verticalSizeClass)`), which changed nothing when taken out on iOS 26.5.
- The swipe branch in testANewPersonHasAWayOutOnTheEmailAndCodeSteps, which has never run.
- The side test's floor for the boxes' top, now 170 pt (#10987 raised it from 150 for the padding), from one
  measurement per iOS version.

## Tests

The class runs only on CI's hosted Macs (no simulator on the fleet Mac). Weakest premise: the 8 pt reading is one
run on one image, and it printed Send again only; Sign in shares the row (fixedSize, one height), so its 8 pt is
reasoned. This PR's own iPhone run is the first to execute the 6 pt check. Larger than both: on its side the pad's frame and the
drawn pad were seen to agree only on iOS 27.0; on CI's iOS 26.5 only the frame has been read (green runs upload no
screenshots), so there the check proves 6 pt against the frame, and that a person sees 6 pt is reasoned.
