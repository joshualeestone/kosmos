# tablefit-9696: a table wider than the bubble loses no column (kosmos#9696)

## Problem
TestFlight 79 (2026-12-02 06:55): a three-column table in a chat bubble showed two columns; the third was entirely past
the bubble's right edge and the second was cut mid-word, with nothing showing the table could scroll. #9619's
MessageTableView sized each column to its widest cell capped at 200 pt (scaled with the text size) and put the grid in a
horizontal ScrollView, so at a large text size two columns fill the bubble.

## Call
Fit first, scroll last.
- `Board.tableColumnWidths(natural:cap:floors:budget:)` (BoardLogic, pure): capped widths if they fit; otherwise every
  column above one common level is brought down to it, the level being the highest at which the table fits (found by
  halving, then rounded down to a whole point); no column below its own floor. When the floors alone are wider than
  the budget the table is wider than the bubble and still scrolls.
- Per-column floor = max(72 pt scaled, the column's longest word + the cell's side padding), measured with UIFont at
  the body size for the reader's text size (semibold for the header). So narrowing wraps between words and never
  splits one (iteration 1, W1). A word wider than the cap (a URL) still breaks, as before #9696.
- `Board.tableBudget(paneWidth:)` = bubbleShare x pane - 2 x bubbleInset, with `Board.bubbleShare` (0.78) and
  `Board.bubbleInset` (14, #7347) named once and used by the bubbles that hold a table (chat bubble, room post,
  pending room post, choices card, file bubble), so the estimate moves with them (iteration 1, C1).
- TableCellsLayout takes `floors` and `budget`; the budget comes from `\.paneWidth`, never the offered width, so #9619's
  rule (a row's height is the same on every layout pass, Angel m8085, #7420) still holds.
- A table that scrolls flashes its indicator each time it comes into view (iOS 17+, `scrollIndicatorsFlash(onAppear:)`;
  iOS 16 no-op).

## Rejected
- Wrapping to the offered width (GeometryReader / ViewThatFits): breaks #9619's stable-height rule and is the #7420 shape.
- Shrinking text (minimumScaleFactor): unreadable cells at the sizes where this bites.
- A trailing fade overlay as the scroll cue: it stays when scrolled to the end; the flashed indicator is the system cue.

- Using the chat's 0.85 share at accessibility sizes for the budget (iteration 1 NIT): MessageBody does not know which
  bubble it is in; the smaller share is safe and only costs some width at those sizes.
- A hand-rolled minimum width per word from character counts: font-dependent guesswork; UIFont measures it.

## Weakest premise
That the word widths measured with UIFont.systemFont match what SwiftUI draws for `.body` (bold, italic and code spans
in a cell are drawn wider than plain text, so such a word may still break). And that 0.78 x pane - 28 is never more than the room a table actually gets. A table inside another card with extra padding
(a choices card, a file card, the task page) would overflow by a few points and scroll a little. Not measured on a device.
Second: that a sideways swipe reaches the table's ScrollView inside the chat list on a device (unproven since #9619).
Fitting removes the need for it in the common case.

## Tests
ios/LogicTests/room/main.swift: fits unchanged; cap holds; the build-79 shape fits with the short column kept; control
with no budget; past the floor it stops and the table is wider; empty; non-negative budget; 500 seeded random tables
(never widened, never under a floor, fits when the floors allow, narrowed at most a point a column more than needed);
the build-79 answer pinned exactly at [108, 108, 90]; a column held at its longest word. Perturbed: no-fit (4 red), no
floor (3 red), over-narrowing by 10% (3 red), floors ignored (4 red).
Simulator build (Debug, as CI's "Simulator SDK build").
