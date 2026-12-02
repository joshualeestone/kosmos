# kosmos#9639 item 4: Swift finds table delimiters by code point, as the board does

Stacked on #9643 (kosmos#9619). Items 1 to 3 of #9639 need a screen (CI or after 18:00); this is the one that does not.

## The defect
Board.messageBlocks compared `|`, `-`, `:` and backticks as Swift Characters. A delimiter followed by an extending code
point (a combining mark, a joiner, a variation selector) is ONE Character in Swift, so it never equals "|"; JavaScript
(pjTableCells, pjTableAligns, the fence regexes) compares code units and sees the delimiter. So "| x |́ y |" was a
two-column table on the board and a different table, or none, on the iPhone, and "```́" opened a fence on the board
and not on the iPhone.

## The call
Every delimiter test is by code point: tableCells splits and unframes the line's scalars; tableAligns checks scalars;
fenceOpen and fenceCloses count backtick scalars; the pipe tests in messageBlocks use unicodeScalars.contains. Trimming
stays NSString trimming (UTF-16 units, as JavaScript's). No other behaviour changes.

## Rejected
- Normalising the text (NFC) first: it changes the cell text the person wrote, and the board does not do it.

## Measured
- Shared cases with U+0301 after a delimiter: a pipe inside a row, a header's only pipe, a body row's only pipe, a space
  at a cell's edge, a dash, a backtick. web.mdtable-cases-9619.test.js runs each against pjRich and pjBody (and pjProse,
  fence cases aside): its 4 tests pass. The dash case and the guards in tableAligns and the no-pipe fast path cannot
  change a result (a separator whose pipe carries a mark fails the dash rule anyway): kept for consistency, not counted
  as fixes.
- Room logic suite on the new parser 1095/1095. CONTROL: the same suite against #9643's parser (run-room.sh given that
  worktree's sources) fails exactly 5 checks, all in the new cases; the dash case passes on both (the old code rejected
  it too), kept as a parity pin.
- Round 1 (sonnet): my header comment named the wrong mark and lost its wrap: reworded. Two cases now also check their
  text stays text. Round 2 (opus): the header-pipe and body-row-pipe tests and the space-before-mark trim had no case:
  three cases added, each checked on the board first. Room 1104/1104; against #9643's parser 11 checks fail, all in
  the new cases (the trim case passes on both: a parity pin).

## #9639 item 1 on the same branch: keep what a table's text reads to (measured, not assumed)
- Measured (timing probe on these logic sources, Swift -O, background priority, so an upper bound): a maximum-size table
  (the 10,000-character limit) took 370 to 570 ms for the chat bubble's spoken label and 200 to 320 ms to read its cells
  for drawing, on EVERY body evaluation: about 0.26 ms per cell in messageText. A 60-cell table: about 40 ms a redraw.
- The call: keep the results by text (NSCache): messageBlocks (keyed by room or chat too), messageTextKept for cells and
  for the bubbles that draw through MessageBody, and messageSpoken. messageText itself is untouched (#9509 edits it).
- After: a second reading 0.001 ms; cells drawn again 0.2 to 0.3 ms; the first reading of a maximum-size table still up
  to about 300 ms once per message (a 60-cell table 0.5 ms). Rejected: a shared NSDataDetector inside messageText (it
  is #9509's function, and creation was only part of the 0.26 ms).
- Tests are key-separation guards only (they fail if a key ignores the text or the room-or-chat reading); whether
  anything is kept was measured by the probe, not by a test. Room 1107/1107; app build clean.
- Review 4 (opus): chat bubbles' link actions (messageLinks) still read the whole message uncached each redraw: now kept
  too. The caches were bounded by count only, while one entry can be 10,000 characters: now by size (cost = UTF-16
  units; 1M, 2M and 1M units), and NSCache still drops entries under memory pressure.
- Review 5 (sonnet): the cost comment overstated the bound: cost is now text length x 20, called a proxy, and the
  comment names every reader of the kept text (messageLinks too). MEASURED that NSCache keys compare code unit by code
  unit: a precomposed e-acute and e + U+0301 (equal Swift Strings, the control) each get their own reading back. Cases
  for a fence close and a colon carrying a mark, board-checked. Room 1119/1119, app build clean.
- Review 6 (opus): no test could see the keeping removed: Board.keptReadings counts real readings, and the suite
  checks a second reading of the same table adds none. The cases that pass on the OLD parser too (regression pins, not
  tests of the fix): the dash, colon, fence-close and space-trim cases. The five that fail on the old parser: a pipe in
  a row, a header's only pipe, a body row's only pipe, a fence opener (five checks with their room readings).
- Review 7 (sonnet): the reading counter sat in the cache-miss branches, so removing the blocks or spoken cache
  outright went unseen: it now counts inside the work (readBlocks, readSpoken, a cell's messageText), under a lock.
  Cost per entry gains 256 for the entry itself. MEASURED, three mutants each removing one cache (spoken, blocks,
  cells): each fails the keeping check (1, 1 and 20 re-readings); the real code reads 23 the first time, 0 after.
  Room 1120/1120, app build clean. Next and last: round 8, a whole-branch read with no plan file.
- Review 8 (opus, the whole branch, no plan file; the last round by Splinter's usage rule): ChatView's two defaults
  (prose and cell format through messageTextKept) had no guard: a source check now pins them, and its control (the
  prose default reverted in the real file, restored after, checked by cmp) fails exactly that check. Three check names
  claimed more than they test: renamed. Counter and cost comments corrected. Room 1121/1121. These last fixes are
  tested, not re-read by a reviewer (the stop rule).
- Not covered by a case: a joiner (U+200D) or a variation selector (U+FE0F) after a delimiter; the code-point method
  treats them as it treats U+0301.
- The PR opens after #9643 merges: this branch is stacked on it and #9643 squash-merges, so it rebases onto main then,
  runs pre-pr there, and the proof is written on that base.

## Round 9 (opus, whole branch after the rebase onto main, which now holds #9643)
- Fixed (blocker): the UI test's "opens no menu" checks looked for "Copy", which Dana's bubble never shows (its long press
  opens MessageActionsSheet, "Copy text"), so they could not fail. Now "Copy text", with a control: a 1 s long press on
  the narrow bubble must open the sheet.
- Fixed: TableBubbleUITests is in ios/tools/ui-sample.sh on both arms (2 checks each), so CI runs it.
- Fixed: a still-frame wait replaces the fixed 1.5 s sleep (the sample-scroll-rested marker is set only by SCROLLUP).
- Fixed: the tall sample's comment names it a by-hand check.
- Measured on the rebased head (simulator 21:48 to 22:09, iPhone 17e, iOS 27.0, deleted after): both tests pass on the
  lazy and UIKit lists (narrow 180 pt, wide 309, screen 390); the long-press control opened the sheet. FitWidth mutant
  (Group in its place): narrow 309 = wide, testANarrowTableKeepsItsBubbleNarrow RED, as it should be. The earlier card
  result (head 49853f9fbb) was before the rebase.
