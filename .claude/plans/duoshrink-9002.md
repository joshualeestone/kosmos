# duoshrink-9002: say where a short chat list's room went (kosmos#9002, Josh's Duo report)

## Finished looks like

- The next "no message on screen" report from a phone carries one more line: the chat column's height, the window and
  its safe area, whether two panes show, and the column split into what is above the list, the list itself and the box's
  strip below it. On Josh's Duo report of 12-21 18:02 the list went 107, 57, 23 pt tall after the app came back from the
  background with the keyboard down, and nothing in the report says what took the room; this line will.
- Board.columnLine is covered by the logic suite (rounding, a squeezed list against a full one, numbers that are not
  finite). The report keeps its heading, so the board's chatdiags reader is unchanged.

## Why a measurement first

No Duo simulator exists on the hosted Macs, and the fleet Mac runs no simulator, so the shrink cannot be reproduced here.
The report Josh's phone already sends is the instrument; this slice makes it name the cause. The fix follows from it.

## Decisions

1. The line goes after the newest-rows line, before the recent events: the board reads only the heading.
2. Measured without redraws (HeightBox, as chatHeight already is): the line is read only when a report is made.
3. The window is the app's active scene's key window (else the first of each): the app is iPhone-only, one scene.

## Split with Renet (#11677)

Renet moves the Duo tab bar into the trailing strip (ContentView.swift, TwoPanes.swift); this branch stays in
ChatView.swift, BoardLogic.swift and the logic suite. Her change moves the bottom safe area under the chat, which this
line reports, so the two can be read together.

## Known limits

- It reports; it does not fix. A fix is the next slice, once a report shows which part grew.
- "above the list" is the list's top in the chat's column, so it includes the banner, the pinned strip and the search bar
  together, not each one, and the diagnostic's own line once a report is showing.
- "box strip" is the composer stack; the band under the home indicator is the window's bottom safe area.
- Weakest premise: that the shrink happens inside the chat's column. If the whole column is short (the window or a parent
  shrank), the line shows that too (column and window against the list), which is still the answer needed.
