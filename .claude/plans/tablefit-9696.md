# tablefit-9696: a table wider than the bubble loses no column (kosmos#9696)

## Problem
TestFlight 79 (2026-12-02 06:55): a three-column table in a chat bubble showed two columns; the third was entirely past
the bubble's right edge and the second was cut mid-word, with nothing showing the table could scroll. #9619's
MessageTableView sized each column to its widest cell capped at 200 pt (scaled with the text size) and put the grid in a
horizontal ScrollView, so at a large text size two columns fill the bubble.

## Call
Fit first, scroll last.
- `Board.tableColumnWidths(natural:cap:floor:budget:)` (BoardLogic, pure): capped widths if they fit; otherwise the
  widest columns are narrowed to one common level until the sum fits; never below `floor`. Past the floor the table
  is wider than the bubble and still scrolls.
- `Board.tableBudget(paneWidth:)` = 0.78 x pane - 28: every bubble that holds a table is at least 0.78 of the pane
  (chat widthShare at ordinary sizes, room posts always) with 14 pt padding each side (#7347).
- TableCellsLayout takes `floor` and `budget`; the budget comes from `\.paneWidth`, never the offered width, so #9619's
  rule (a row's height is the same on every layout pass, Angel m8085, #7420) still holds.
- Floor 72 pt, @ScaledMetric with body text.
- A table that still scrolls flashes its indicator on appear (iOS 17+, `scrollIndicatorsFlash(onAppear:)`; iOS 16 no-op).

## Rejected
- Wrapping to the offered width (GeometryReader / ViewThatFits): breaks #9619's stable-height rule and is the #7420 shape.
- Shrinking text (minimumScaleFactor): unreadable cells at the sizes where this bites.
- A trailing fade overlay as the scroll cue: it stays when scrolled to the end; the flashed indicator is the system cue.

## Weakest premise
That 0.78 x pane - 28 is never more than the room a table actually gets. A table inside another card with extra padding
(a choices card, a file card, the task page) would overflow by a few points and scroll a little. Not measured on a device.
Second: that a sideways swipe reaches the table's ScrollView inside the chat list on a device (unproven since #9619).
Fitting removes the need for it in the common case.

## Tests
ios/LogicTests/room/main.swift: fits unchanged; cap holds; the build-79 shape fits with the short column kept; control
with no budget; past the floor it stops and the table is wider; empty; non-negative budget; 500 seeded random tables
(never widened, never under the floor, fits whenever the floor allows). Perturbed: no-fit (4 red), no floor (3 red).
Simulator build (Debug, as CI's "Simulator SDK build").
