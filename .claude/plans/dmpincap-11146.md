# dmpincap-11146: the direct strip never draws taller than its cap

Addresses kosmos#11146 (its third open item, from #11160's round 13).

## Problem
The direct conversation's pinned strip draws its lines at their own height until they measure taller than the cap, which is 40% of the chat's height. Only then does it switch to a ScrollView at the cap. A long decision opened in the strip is therefore drawn uncapped for a frame or two. That can shrink the chat list to almost nothing and let it grow back, which moves the list's end marker and can set off the follow and "New messages" logic. It happens only in a chat with a pin.

## Change
Under the cap, the plain branch is now framed at the lines' last measured height, which is a fixed height. The lines inside it are held at their own height (`fixedSize(horizontal: false, vertical: true)`) and clipped.
- **Opening a long decision:** it draws for one frame at the height it had (the collapsed height, under the cap). When its own height is measured, it then either grows to that height or hands over to the ScrollView at the cap. Opening never draws it past the cap. This does not cover the cap itself shrinking (the keyboard rising, a rotation). The cap reads the chat's height from a reference box, as before this change, so the strip keeps its stored height until something else redraws it.
- **A short strip:** it is exactly its lines' height, as before.
- **Before the first measure** (the strip just appeared) the frame passes the lines' own height through, as before.
- The measuring background stays on `lines`, inside `fixedSize`, so it reads the lines' own height and never the clipped frame's.

## Rejected
- **`frame(maxHeight: cap)` (round 1's BLOCKER):** a max-height frame with no minimum grows to the height its parent offers. In the body's VStack, that would have made every short strip 40% of the chat. RoomView's strip records the same trap.
- **The room's form, `ScrollView` with `.frame(height: min(pinLinesHeight, cap))`:** it draws a zero-height strip before the first measure. It would also change the plain branch's button structure, which #11146's focus counting was built around.
- **Capping without `fixedSize`:** proposing a shorter height lets the Text truncate to fit, so the lines never measure taller and the scroll never takes over.

## Weakest premise
That a fixed `frame(height:)` around `fixedSize` lines lays out on iOS 16 as SwiftUI documents it: the lines at their ideal height, clipped to the frame, with the background measuring the ideal height. This is reasoned, not measured, since no simulator runs on this Mac. CI's design shot of the open strip (three wrapped lines, under the cap) shows the short case. If that shot shows the strip at its lines' height, the premise holds for it.

## Tests
- A logic check reads pinStrip's body. It requires the fixed-height form and refuses any `frame(maxHeight`. Two mutants each fail only that check: one adds a `frame(maxHeight: cap)`, and one restores the bare `lines`.
- Typecheck of all app sources rc 0; logic 3,367/3,367.
