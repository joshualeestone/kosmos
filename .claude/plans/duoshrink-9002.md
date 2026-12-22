# duoshrink-9002: say where a short chat list's room went (kosmos#9002, Josh's Duo report)

## Finished looks like

- The next "no message on screen" report from a phone carries one more line: the chat column's height, the window and
  its safe area, whether two panes show, the column split into what is above the list, the list itself and the box's
  strip below it, and what those three leave of the column. On Josh's Duo report of 12-21 18:02 the list went 107, 57, 23 pt tall after the app came back from the
  background with the keyboard down, and nothing in the report says what took the room; this line will.
- Board.columnLine is covered by the logic suite (rounding, the left-over sum, a squeezed list against a full one, a huge number clamped, numbers that are not
  finite). The report keeps its heading, so the board's chatdiags reader is unchanged.

## Why a measurement first

No Duo simulator exists on the hosted Macs, and the fleet Mac runs no simulator, so the shrink cannot be reproduced here.
The report Josh's phone already sends is the instrument; this slice makes it name the cause. The fix follows from it.

## Decisions

1. The line goes after the newest-rows line, before the recent events: the board reads only the heading.
2. The new measurements (above the list, the strip) are kept in HeightBox references, as chatHeight already is, so they
   cause no redraws; the list's height is the report's existing diagViewport. The safe area is the window's insets, read
   when the report is made (in two panes it can differ from the column's).
3. The window is the app's active scene's key window, else its first shown window at the normal level (not the keyboard's),
   else its first: the app is iPhone-only, one scene.

## Split with Renet (#11677)

Renet moves the Duo tab bar into the trailing strip (ContentView.swift, TwoPanes.swift); this branch stays in
ChatView.swift, BoardLogic.swift and the logic suite. Her change moves the bottom safe area under the chat, which this
line reports, so the two can be read together.

## Known limits

- It reports; it does not fix. A fix is the next slice, once a report shows which part grew.
- "above the list" is the list's top in the chat's column, so it includes the banner, the pinned strip and the search bar
  together, not each one (the search bar is never there: no report is made in search mode).
- "left over" is expected near 0 on a normal layout (reasoned from the strip's inset ending the list above it, not measured):
  read a Duo report against one from a normal open before taking a number as the cause.
- The column is measured outside the tab-bar, actions and links wrappers, while "above the list" is read in the named
  space set inside them; any height a wrapper adds or takes lands in "left over", so a nonzero "left over" can be a wrapper
  inset rather than a cause.
- The list's reader also follows its position in the column, so during a keyboard animation it runs once a frame. It only
  writes a HeightBox (no redraw), which is acceptable for a diagnostic.
- The window is read when the report is made; after a return from the background the scene may not be foreground-active
  yet, and the first-scene fallback still gives the real window size and safe area.
- The source pins check that each piece of wiring exists, not where it sits; a reader on the wrong view would show as
  impossible numbers (a negative "left over") in the first real report.
- The list and above-the-list numbers come from the conversation's list; with no conversation open they are stale, but
  the no-message report needs messages, so it is made only with one open.
- "box strip" is the composer stack; the band under the home indicator is the window's bottom safe area.
- Weakest premise: that the shrink happens inside the chat's column. If the whole column is short (the window or a parent
  shrank), the line shows that too (column and window against the list), which is still the answer needed.
