# tailheights-7420: the blank capture says the newest rows' heights (#7420)

## Why

Josh's build 76 diagnostic (11-30 12:52, iOS 26.7.3) landed 2407 pt short of the list's end after a send
from higher up, and 2244 pt short after the recovery rebuilt the list, although the list's height estimate
had shrunk six-fold between the two (1381 pt a message, then 207). A miss that does not scale with the
estimate points at something of fixed size near the end, most likely the newest rows themselves. The
simulator has not reproduced it (iOS 27: the varied chat, the 20 tall replies, and a 24-paragraph newest
reply all landed correctly with the re-looks off), so the next phone blank has to say it.

## Done when

A blank capture ("no message on screen") carries one line naming the newest three rows' last measured
heights, oldest first, or "not drawn" for a row the list has not drawn since the chat (or its rebuilt list)
began; the same line follows the "after one try" reading. A logic test pins the line's wording and a
control shows a drawn and an undrawn row read differently.

## Changes

- `RowTops.height`: each row's last measured height, kept after the row stops being drawn, cleared with
  the rest on a fresh chat or a rebuild (`reset`).
- `Board.newestHeights(_:heights:kept:)`: the line. `kept: false` (below iOS 26, or the keyboard hold's
  Debug control, where `RowTops.set` records nothing) says heights are not kept, never "not drawn".
- `diagCheck` / `diagCapture` take the newest three item ids from their call sites.

## Out of scope

Any change to where a send or a rebuild lands. Not shipped without a check that can fail (see #7420).

## Rejected

- Recording every row's height in the capture: the ring is short by design, and the question is the tail.
- Inferring "never drawn" from `RowTops.last`: it keeps the top, not the height.
