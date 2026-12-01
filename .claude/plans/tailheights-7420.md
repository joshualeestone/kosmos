# tailheights-7420: the blank capture says the newest rows' heights (#7420)

## Why

Josh's build 76 diagnostic (11-30 12:52, iOS 26.7.3) landed 2407 pt short of the list's end after a send
from higher up, and 2244 pt short after the recovery rebuilt the list, although the list's height estimate
had shrunk six-fold between the two (1381 pt a message, then 207). A miss that does not scale with the
estimate points at something of fixed size near the end, most likely the newest rows themselves. The
simulator has not reproduced it (iOS 27: the varied chat, the 20 tall replies, and a 24-paragraph newest
reply all landed correctly with the re-looks off), so the next phone blank has to say it.

## Done when

A blank capture ("no message on screen") carries one line with the newest three message rows' heights as
last recorded, oldest first, or "no height recorded" for each row with none; the same line follows the
"after one try" reading, prefixed "since the rebuild, " when the recovery rebuilt the list (the rebuild
clears every row's record). The width capture ("a row wider than the screen") carries the line too. A logic test pins the line's wording and a
control shows a row with a height and one without read differently.

## Changes

- `RowTops.height`: each row's height as last recorded by its own observer in `RowTop`, kept after the row stops being drawn, cleared with
  the rest on a fresh chat or a rebuild (`reset`).
- `Board.newestHeights(_:heights:kept:)`: the line. `kept: false` (below iOS 26, or the keyboard hold's
  Debug control, where `RowTops.set` records nothing) says heights are not recorded, never "no height recorded".
- `diagCheck` / `diagCapture` take the newest three message rows' ids (`Board.newestRowIds`, day lines left out) from their call sites.

## Tradeoff

A second `onGeometryChange` per row (height only) rather than reading the height from the existing row
reading: that reading's equality leaves out a change at a row's bottom on purpose (the keyboard hold must
not wake for it), so the newest row growing in place would never update a height taken from it. The cost is
one more Double-valued geometry observer per drawn row on iOS 26 and later, in the chat and in rooms (which
share RowTop). A height is kept after its row stops being drawn, so it can be older than the row.

## Out of scope

Any change to where a send or a rebuild lands. Not shipped without a check that can fail (see #7420).

## Rejected

- Recording every row's height in the capture: the ring is short by design, and the question is the tail.
- Inferring "never drawn" from `RowTops.last`: it keeps the top, not the height.
