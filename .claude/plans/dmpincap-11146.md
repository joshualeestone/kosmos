# dmpincap-11146: the direct strip never draws taller than its cap

Addresses kosmos#11146 (its third open item, from #11160's round 13).

## Problem
The direct conversation's pinned strip draws its lines at their own height until they measure taller than the cap, which is 40% of the chat's height. Only then does it switch to a ScrollView at the cap. A long decision opened in the strip is therefore drawn uncapped for a frame or two. That can shrink the chat list to almost nothing and let it grow back, which moves the list's end marker and can set off the follow and "New messages" logic. It happens only in a chat with a pin.

## Change
In the plain branch, the lines are held at their own height (`fixedSize(horizontal: false, vertical: true)`), and the frame is capped at the cap (`frame(maxHeight: cap, alignment: .top).clipped()`).
- Short lines are unchanged: their own height is under the cap.
- Long lines draw at the cap, clipped, for the frame before the measure, and then the ScrollView takes over at the same height. The list sees one height, not two.
- The measuring background stays on `lines`, inside `fixedSize`, so it still reads their own height and the switch still happens.

This reverses the earlier rule of "never a frame at a height not yet measured". That rule existed so the strip never showed a frame at the wrong height. With the cap applied from the start, the first frame is already at the final height.

## Rejected
- `frame(height: min(pinLinesHeight, cap))` on a ScrollView, as the room strip does: it draws a zero-height strip before the first measure, which is the opposite jump.
- Capping without `fixedSize`: proposing a shorter height lets the Text truncate to fit, so the lines never measure taller and the scroll never takes over.

## Weakest premise
That `fixedSize` with `frame(maxHeight:)` lays out on iOS 16 as it does in SwiftUI's documentation (ideal height, then clipped at the cap). This is reasoned, not measured: no simulator runs on this Mac. CI's design shot of the open strip (three wrapped lines, under the cap) shows the short case only.

## Tests
- A logic check pins the plain branch's form. A mutant restoring `else { lines }` fails only that check.
- Typecheck of all app sources rc 0; logic 3,367/3,367.
