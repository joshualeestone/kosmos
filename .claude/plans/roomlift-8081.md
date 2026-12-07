# roomlift-8081: the room's box holds as the keyboard comes back over the photo tray

**Card:** kosmos#8081. In a project room on an iPhone 17e, closing the + photo tray back to the keyboard lifted the box
about 39 pt for a moment.

## Finished looks like
Recorded frames on the 17e (iOS 26.5) show the box still through the swap back, the 45 pt allowance in
`AttachMenuUITests.testTheBoxHoldsThroughTheSwapInARoom` is gone, and something that can fail guards the fix.

## Cause (measured 12-05, card comments 01:00 and later)
A scratch build logged the room's and the box's laid-out frames and the keyboard's notifications:
- The room's parts that cannot shrink (lines above the list 64 pt, the line under it 19.7, the box with the tray 363)
  come to 446.7 pt. The list is the only part that gives.
- As the keyboard comes back, the room is offered the space above it, 408 pt on the 17e. It overflowed by 38.7, was
  centred (top up 19.35, measured 19.3), and so did not reach the keyboard's edge, where `.ignoresSafeArea(.keyboard)`
  would have stretched it while the tray is open. The box was laid out 38.7 pt high for one layout.
- 16 Plus: about 457 against 474 offered; it fits, nothing moves. The chat: box and tray in `.safeAreaInset`, so almost
  nothing in it is fixed; no layout changes at all (control run).

## Change
1. `RoomView.body`: `.frame(minHeight: 0, maxHeight: .infinity)` immediately before the keyboard rule, so the room fits
   what it is offered and the rule applies. Alignment does not matter for #8081 (once the frame takes what it is offered,
   the room fits). Centred, the default, so a room that genuinely cannot fit (landscape with a panel or reply bar, large
   text) gives way exactly as on main. Rejected: top (review 1: an overflow would all go onto the box) and bottom
   (review 2: it would all go onto the search bar and the lines above the list, under the solid top bar where they cannot
   be tapped). The scratch run used top; the branch run validates the centred frame.
2. `AttachMenuUITests`: the `backAllowance` parameter and the room's 45 pt go; the room is held to the chat's 1.5 pt.
3. Room logic tests: a source pin on the frame sitting right before the keyboard rule (only comment lines between),
   because the UI check's readings usually miss the lift: CI caught it once (11-05, 427 against 466), and 5 of 5 passed
   locally while recorded frames showed it. Control: deleting the frame fails the pin.

## Evidence
- Scratch build with the frame, 17e and 16 Plus: the check passes at 1.5 pt; the layout log shows no move of the room or
  the box through either swap (before: two bad layouts on the 17e); 20 fps frames of the swap back show the box still,
  against last night's frames of the same swap showing it rise.
- Rejected: moving the room's box into `.safeAreaInset` as the chat does. Larger, and a risk to the room's keyboard checks.

## Weakest premise
Two, the same mechanism from both sides. That a frame with minHeight 0 and maxHeight infinity takes the size it is offered
even when its content is larger, and that SwiftUI stretches a view into an area it ignores only when the view's edge
touches that area. Both fit every arm measured (17e and 16 Plus, with and without the frame, chat control); neither is
documented that I found, and no smaller phone (SE) or iPad split view was run.

## Validation
- Branch at a2518d5553 (the centred frame), iPhone 17e, iOS 26.5, 12-05 02:05: AttachMenuUITests (room swap held to 1.5 pt),
  RoomKeyboardUITests and RoomOpensAtNewestUITests, 27 tests, 0 failures (1 skipped). Recorded at 20 fps: the box line
  stays at one height through the swap back from the tray to the keyboard
  (~/.cache/claude-handoffs/evidence-8081/branch-a2518d-17e-close-20fps.png).
- Room logic tests 1254/1254; the pin fails with the frame deleted.
