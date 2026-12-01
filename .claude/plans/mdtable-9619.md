# kosmos#9619: the iPhone chat draws a Markdown table as a table

Josh, 2026-12-01 10:46 CST: "Is there a way that we could render charts better on the mobile app, kind of like we do on
the desktop app?" The screenshot is a Markdown table drawn as raw pipes. Splinter's review (on the card) is the spec.

## State on main (cbafb016f1, read 12-01)
- iOS draws every message bubble as ONE `Text(Board.messageText(s))` (BoardLogic.swift ~1506): Foundation's
  `AttributedString(markdown:)` with `.inlineOnlyPreservingWhitespace`. Inline only, so a table can never come out of it.
  Callers: ChatView `formatted` (~3426, the DM bubble), RoomView ~1882 (room rows), TaskPageView ~242.
- April's open PR #9509 (#9490) changes `messageText` to go through a new `inlineMarkdown` (single tildes stay
  tildes). This card builds on that: every prose piece and every cell goes through `messageText`, so a tilde in a cell
  behaves as in a sentence. My new code sits away from her hunk so the two merge cleanly in either order.
- The board's table rules (web/index.html ~80380, #2701): `pjTableCells` (split on `|`, a leading and trailing `|` is
  framing), `pjTableAligns` (a separator row needs a `|` and a `-`, every cell `:?-+:?`), and the loop in `pjProse`: a
  line is a table header ONLY when the next line is a valid separator; body rows run until a blank line or a line with
  no `|`. Missing cells draw empty, extra cells are dropped (header count rules). The board scrolls a wide table inside
  `.mdtablewrap` rather than widening the bubble.
- The chat list is a UICollectionView whose self-sizing cells host the SwiftUI rows (ChatList.swift, #8221). #7420 is
  rows whose height changes after the list is laid out.

## The call
1. **One parser, the board's rules, one shared corpus.** `Board.messageBlocks(_ s: String) -> [MessageBlock]`
   (`.text(String)` or `.table(header: [String], aligns: [Align], rows: [[String]])`), a straight port of the three
   functions above, in a new BoardLogic section (not near messageText). Fenced code (```) is never scanned for tables,
   as on the board, where pjBody hands only prose to pjProse.
   A corpus file `test-support/mdtable-cases.json` (input, expected blocks) is run by BOTH a node test against the
   board's own functions (extracted from web/index.html the way the existing web.* tests read it) and a Swift logic
   test (LogicTests/room) against `messageBlocks`. A rule change on either side then fails one of them. Cases: framed
   and unframed, alignment colons, stray pipes in prose, a pipe line above `---` (text plus rule, not a table), blank
   line ends a table, a row with fewer and more cells, CRLF, a table inside a fence, bold/code/links in cells, a table
   at the very start and very end, two tables in one message.
2. **Drawing.** (SUPERSEDED by "Decided after Angel" below: always scroll sideways, no ViewThatFits.) The bubble's body becomes a VStack of the blocks: prose as today's `Text(messageText(...))`, a table as
   a SwiftUI `Grid` (shaded header row, hairline borders, each cell `Text(messageText(cell))`, aligned per column).
   A table that fits the bubble width wraps its cells; a wider one scrolls sideways inside the bubble
   (`ScrollView(.horizontal)`) and never widens the bubble. Choice between the two by `ViewThatFits(in: .horizontal)`.
   **Height in one pass:** no GeometryReader, no @State set from a measurement, no `onAppear` resize. Grid,
   ViewThatFits and a horizontal ScrollView all size during the first layout. A message with no table draws exactly as
   today (the same single Text), so no existing row changes. Whether this holds inside ChatList's self-sizing cells
   is the question for Angel (below), and the iOS 27 long-chat run is how it is measured.
3. **Accessibility and copy.** (As built: the table is ONE VoiceOver element, labelled "Table: <headers>. <header: cell,
   ...>. ..." by Board.tableSpoken; no header trait, since the rows are inside one label. A chat bubble's own label reads
   the same words through Board.messageSpoken.) Copy keeps giving the message's original text (the context menu already copies the raw string:
   check, do not assume). Dynamic Type: cells use the bubble's font, so the largest size wraps or scrolls, never clips.
4. **Other text surfaces.** Search: the iPhone chat has none. Quote/reply and the notification text: find where each
   reads the message and measure what a table message shows there; if it is raw `|---|`, give those a plain form (the
   separator line dropped, cells joined by spaces). Not built until measured.

## Rejected
- A WKWebView per table (the board's HTML): a web view sizes itself after load, which is exactly #7420's row that
  changes height, and costs a process per bubble.
- Swift's full `AttributedString(markdown:)` (not inline-only): Foundation's parser has no tables either, and it would
  change how every existing message draws.
- Measuring the table in a second pass to pick wrap or scroll: #7420's fault line, named on the card.
- Charts (drawn graphs): not in this card, the board draws none in a message either (card's own scope line).

## Weakest premises
- That `ViewThatFits` + `Grid` inside a UIHostingConfiguration/self-sizing cell gives its final height on the first
  sizing pass. Angel knows the cell; I ask before building the view (the parser and corpus do not depend on it).
- That "charts" means tables (the card's own weakest premise; the screenshot is a table).

## Constraints today (Splinter, 10:49): no simulator boot or simulator test run on this Mac until 18:00; Swift builds
at background priority through the queue. So: logic suite (run.sh) through the queue here; the shots and the iOS 27
long-chat run go to CI. Branch only until Baron pins 0.8.41.

## Tests
- node: web.mdtable-cases-9619.test.js runs the corpus against the board's pjTableCells/pjTableAligns/pjProse.
- Swift: LogicTests/room cases for messageBlocks over the same corpus, plus the a11y row label function.
- Mutants: drop the "next line must be a separator" rule; drop the separator's pipe requirement; scan inside fences;
  stop body rows at a pipe-less line no more. Each must turn a corpus case red on BOTH sides.
- iOS 27 (CI): sample board with a 2, 3 and 6 column table in a long chat opens at the newest message; shots light
  and dark, default and largest text size, beside the board's drawing.

## Decided after Angel (m8085, 12-01 10:51) and April (m8084, 10:50)
- **Layout: always scroll sideways, columns capped.** Angel: ViewThatFits picks by the width the cell is OFFERED, and a
  self-sizing cell is not guaranteed its final width on the first pass, so wrap-vs-scroll can flip and the row's height
  jumps after rows below it are placed: #7420's fault exactly. With every column capped (start at 200 pt, cells wrap
  inside the cap) inside ScrollView(.horizontal), the row's height depends only on the text at a fixed width: the same
  on every pass, width and rotation. Grid gets .fixedSize(horizontal: false, vertical: true). No ViewThatFits. This
  replaces item 2's "wraps if it fits" (rejected now, for that reason). Cost: a narrow 2-column table is left-aligned at
  its natural width (under the caps) rather than stretched; a 2 or 3 short-column table still fits without scrolling.
- **Lists:** the lazy SwiftUI list is what every phone draws unless Settings' "New chat list" is on, so test the table
  there FIRST, then ChatList. Angel has not measured Grid in either list's cells: CI checks are the evidence.
- **CI checks (Angel):** a sample chat with a tall table as the NEWEST message, with the existing chat-opens-at-newest and
  box-grow checks run against it; a diag capture read for #9583's newest-heights line (a row whose height moved after
  first draw).
- **Text path (April):** inlineMarkdown's three guards are computed over its own input only, so a cell read alone gives
  the same result, stricter if anything (a tilde pair cannot pair across two cells). Pass each piece through
  messageText, not inlineMarkdown, so the link filtering happens per cell too. No change on #9509.
- **Board side measured:** web.mdtable-cases-9619.test.js runs the shared cases (22 at round 6) against pjRich, pjBody and pjProse. Mutants
  on the board (separator's pipe, separator's cell rule, leading-pipe framing, the fence close length) each red. The
  blank-line condition in the body loop is an equivalent mutant: a line with a pipe is never blank.

## Built (12-01 ~11:05) and measured so far
- Board.messageBlocks / tableCells / tableAligns / tableRowLabel (BoardLogic.swift, an extension at the end, away
  from #9509's hunk). A message with no table returns [.text(s)] with s exactly as given.
- MessageBody + MessageTableView + TableCellsLayout (ChatView.swift beside BubbleText). The DM bubble (BubbleText) and
  room rows from this computer (RoomView; outside rows stay plain words) draw through MessageBody. Every column is
  its widest cell capped at 200 pt; rows are their tallest cell at those widths; the Layout never reads the offered
  width, so its size is the same on every pass (Angel's property). Wider than the bubble: scrolls inside it.
- VoiceOver: the table is one element, "Table: <headers>. <header: cell, ...>. ..." (tableRowLabel per row).
- Other surfaces, measured by reading the code: chat search (Board.chatFilter) matches the raw text and shows the
  row itself, now drawn as a table: as the board's talkFilterRows, no change. Copy copies the raw text (ChatView
  item.text, RoomView roomWords): the card's "Copy gives the original text". A room reply's gist is the first line, as
  the board's pjReplyGist: a post opening with a table quotes its header row (never the |---| line), the same on both;
  left at parity. The notification text is built by the Mac, the same text the board's own notices carry: not this card.
- Corrected in flight: I first wrote "the iPhone chat has no search"; it has one (#7089). It needed no change.
- Angel (m8087): the box-grow check already fails on main and build 77 (#7817, newest message 372 to 413 against box
  top 394, 4 of 4 on iOS 27), and ui-sample.sh leaves it out of CI. Judge the table by whether those numbers move
  against a no-table control, never by pass or fail; it needs its own job or a by-hand run after 18:00.

## Review rounds (blind, alternating models)
- Round 1 (sonnet): VoiceOver read a chat table pipe by pipe; edge blank lines; no-pipe fast path; trim parity. Fixed 995a795bf3.
- Round 2 (opus): room posts follow pjBody (an unclosed fence reads the whole post with no fences): messageBlocks(room:),
  room_tables in the shared cases, run against pjBody too; pending bubble's spoken label; link actions on a room table;
  FitWidth so a table does not stretch its bubble. Fixed e650a3da00.
- Round 3 (sonnet): a room table's rows stop at a fence opener; file and choice bubbles draw through MessageBody; a
  pending room post parses as a room; TableCellsLayout caches its measurements.
- Deferred NITs, with reasons: a pipe, backtick or dash followed by a combining mark (documented at the parser; JS
  splits by code unit); inner cell lines 1 pt against a 0.5 pt edge (cosmetic, judge on the CI shots); text_kept is a
  substring check (the tables' equality is the strong check); VoiceOver cannot scroll the table (its label reads it all).
- Still only reasoned, for CI: that ScrollView(.horizontal).sizeThatFits(.unspecified) gives the table's own width, so
  FitWidth narrows the bubble. If it does not, every table bubble is full width (height unaffected).
- Round 4 (opus): files bubble spoken label; a room table's cells mark mentions (format: prose); task detail draws
  tables; ScaledMetric cap; empty cells not read; TableAlign.unset. Fixed b93f1e53c2.
- Round 5 (sonnet): plan item 3 claimed a header trait that does not exist (text corrected above). Deferred, with
  reason: a table's size is bounded by the board's 10,000-character message limit (worst case about 1,600 one-letter
  rows) and the board does not cap tables either; the CI long-chat run adds a maximum-size table to measure it.
  Duplicates of recorded items: FitWidth's width (CI shots); messageSpoken in room mode (no room caller reaches it).
- Round 6 (opus): VoiceOver read a cell's Markdown as typed (asterisks, backticks, [text](url)); cells are now spoken
  as drawn (Board.cellSpoken). Doc text corrected (MessageBody comment, the cases file's "about", these counts, the
  extending-code-point note). The bare `FitWidth { }` form compiled in the round 2 to 4 iOS builds (measured).
  Added to the CI / by-hand checks: a sideways drag that starts on a table cell scrolls the table and does not start the
  bubble's long press (ComposerExtras.swift's highPriorityGesture).
- Round 7 (sonnet): a table read each cell three times per draw (draw, links, words): now once, and the links and
  spoken label come from that reading (tableSpoken(cell:)). The layout's placement guards a stale cache. A \r is dropped
  only before a \n, as /\r?\n/ splits. Duplicates: FitWidth's width; layout drawn only in CI. Room 1078/1078; the iOS APP build (xcodebuild, Kosmos scheme) ran at that head too, rc 0.
  Committed locally and NOT pushed at 14:29: Baron (m8170) asked for no pushes while the 0.8.41 cut is redone.
- Round 8 (opus): a room post whose last fence closes with a \r and no final \n stayed open on the iPhone (pjBody's close
  takes \r?$): room-mode fenceCloses now drops one trailing \r, with a shared case both sides check. messageSpoken's unused
  room parameter removed. Deferred (rule: past 8 rounds WARNINGs go to a follow-up card): the chat bubble's label parses
  the message a second time; a largest-text-size shot after a live Dynamic Type change, for the layout cache.
- Then one final whole-branch read with no plan file (Splinter's rule 4: the last round reads nothing as settled).
- Final whole-branch read (sonnet, no plan file): my round-8 fix let a room line ending \r\r close a fence (one \r went
  in the split, my rule took the second); pjBody allows one. Room fences are now read on lines split at \n alone, as
  pjBody reads them, with a shared case both sides check. Room 1085/1085, main 2819/2819, app build rc 0 (14:45).
  Its other WARNING is the FitWidth width already listed for CI. The loop stops here by Splinter's usage rule (8 rounds;
  past them WARNINGs go to a follow-up card): this last fix was tested on both sides but read by no reviewer after it.
