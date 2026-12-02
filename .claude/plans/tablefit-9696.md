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
- Per-column floor: `Board.tableColumnFloors(drawn:raw:measure:floor:wordCap:inset:slack:)` (pure, tested with a
  fixed-width measure): max(72 pt scaled, min(longest word + 2 pt, 0.6 x columnCap) + the cell's side padding). Each
  word is measured in each style its cell may draw it in (semibold header, bold markers, code span). The view measures
  with UIFont at the body point size UIKit gives for the reader's DynamicTypeSize, each weight a step heavier with Bold
  Text on, and keeps the floors in an NSCache by text, text size and Bold Text. History: iteration 1 added the word
  floor, iteration 2 the cap, styles, slack and cache, iteration 3 Bold Text and bold-at-bold, iteration 4 the real body
  size and the move into BoardLogic so it is tested; iteration 5 exact checks on every caller's share; iteration 7 replaced
  a hand-written text-size table (iterations 4 and 5) with the SDK's UIContentSizeCategory(DynamicTypeSize), iOS 15+,
  and made the floors' cache key length-prefixed.
- `Board.tableBudget(paneWidth:share:inset:)` = share x pane - 2 x inset. `MessageBody` takes `tableShare` and
  `tableInset` from what it sits in: a chat bubble passes its widthShare (0.78, or 0.85 at accessibility sizes), a room
  post the default `Board.bubbleShare`, the choices and file cards `max(widthShare, Board.cardShare)`, the task page 1
  with a 16 pt inset (iteration 2; iteration 4 put the task page's scroll view under measuresPaneWidth so two panes give
  the page's own width). `bubbleShare`, `bubbleInset` and `cardShare` are named in BoardLogic and used by the frames and padding of the bubbles
  and cards that hold a table (and the room's link preview width).
- TableCellsLayout takes `floors` and `budget`; the budget comes from `\.paneWidth`, never the offered width, so #9619's
  rule (a row's height is the same on every layout pass, Angel m8085, #7420) still holds.
- A table that scrolls flashes its indicator each time it comes into view (iOS 17+, `scrollIndicatorsFlash(onAppear:)`;
  iOS 16 no-op).

## Rejected
- Wrapping to the offered width (GeometryReader / ViewThatFits): breaks #9619's stable-height rule and is the #7420 shape.
- Shrinking text (minimumScaleFactor): unreadable cells at the sizes where this bites.
- A trailing fade overlay as the scroll cue: it stays when scrolled to the end; the flashed indicator is the system cue.
- A hand-rolled minimum width per word from character counts: font-dependent guesswork; UIFont measures it.
- Device or simulator screenshots of the build-79 shape before merge (iteration 2 CONVENTION, deferred): the SwiftUI
  layout is not covered by the logic tests, and no simulator check here draws a chat table. The card stays open
  (needs-release, then needs-device) until a TestFlight build carrying it is checked on a phone, which is the check that
  failed on build 79. That phone check should include a table with italic words and, in a room, an @mention in a
  cell: floors are measured in regular, semibold, bold and code only (iteration 8 WARNING), and the 2 pt slack is the
  only margin for other styles.

## Weakest premise
That the word widths UIFont.systemFont measures (with the weight steps the code takes for bold markers, the header and
Bold Text, plus 2 pt slack) are at least what SwiftUI draws for `.body`; italic is not measured separately. Not
measured on a device. And that each caller's share and inset (MessageBody's tableShare and tableInset) is what its
container really gives; a container with extra padding not counted there scrolls by the difference. measuresPaneWidth
measures only in two panes; elsewhere \.paneWidth is the screen's, so a page narrower than the screen (a sheet on a
larger device) gets a budget wider than it is, and its table scrolls as before #9696.
Second: that a sideways swipe reaches the table's ScrollView inside the chat list on a device (unproven since #9619).
Fitting removes the need for it in the common case.

## Tests
ios/LogicTests/room/main.swift: fits unchanged; cap holds; the build-79 shape fits with the short column kept; control
with no budget; past the floor it stops and the table is wider; empty; non-negative budget; 500 seeded random tables
(never widened, never under a floor, fits when the floors allow, narrowed at most a point a column more than needed);
the build-79 answer pinned exactly at [108, 108, 90]; a column held at its longest word. Perturbed: no-fit (4 red), no
floor (3 red), over-narrowing by 10% (3 red), floors ignored (4 red).
Simulator build (Debug, as CI's "Simulator SDK build").
