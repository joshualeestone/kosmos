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
- Per-column floor = max(72 pt scaled, min(longest word + 2 pt, 0.6 x columnCap) + the cell's side padding), the word
  measured with UIFont at the body size for the reader's text size, in each font the cell may draw it in (semibold for
  the header or bold markers, monospaced for a code span). Iteration 1 (W1) added the word floor; iteration 2 capped it
  so unspaced text (CJK, a URL) cannot pin a column, added the fonts and the slack, and keeps the floors in an NSCache
  by text and text size so redraws do not measure again.
- `Board.tableBudget(paneWidth:share:inset:)` = share x pane - 2 x inset. `MessageBody` takes `tableShare` and
  `tableInset` from what it sits in: a chat bubble passes its widthShare (0.78, or 0.85 at accessibility sizes), a room
  post the default `Board.bubbleShare`, the choices and file cards `max(widthShare, Board.cardShare)`, the task page 1
  with a 16 pt inset (iteration 2). `bubbleShare`, `bubbleInset` and `cardShare` are named once in BoardLogic.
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

- Device or simulator screenshots of the build-79 shape before merge (iteration 2 CONVENTION, deferred): the SwiftUI
  layout is not covered by the logic tests, and no simulator check here draws a chat table. The card stays open
  (needs-release, then needs-device) until a TestFlight build carrying it is checked on a phone, which is the check that
  failed on build 79.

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
