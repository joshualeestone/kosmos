# tables-8046: Markdown tables and italics in the chat bubbles (kosmos#8046 audit, slice H)

The audit (comment 7470672658) lists, under item 10, markdown tables (ChatView.swift 3430-3510) and, under Partial,
"Markdown: no italics". Liu Kang (m9007): slice H, off android-shell-8046 at 818e29cd41; opened after replyfiles-8046.
Measured against the iPhone's code (ChatView.swift MessageBody, MessageTableView, FitWidth, TableCellsLayout;
BoardLogic.swift messageBlocks, tableCells, tableAligns, tableSpoken, tableRowLabel, messageSpoken), not memory.

## What the iPhone does (read from its code at 818e29cd41)

- A message with no table is the one Text it always was. One with a table is its pieces in order (text, table, text),
  8 pt apart; empty lines at the ends of a text piece beside a table are dropped.
- What counts as a table is the board's rule (pjRich), shared through test-support/mdtable-cases.json (32 cases, read
  by the board's test and the iPhone's): a line holding `|` whose next line is a separator (`|` and `-`, every cell
  dashes with an optional colon at either end) is a header; body rows run to a line with no `|`; nothing inside a code
  fence is a table (an unclosed fence runs to the end of the message); rows are padded or cut to the header's width;
  cells are trimmed as JavaScript's trim() trims.
- Drawing: each column as wide as its widest cell, capped at 200 pt at the default text size and growing with it; cells
  wrap inside that; each row as tall as its tallest cell. On main (kosmos#9696, newer than the shell branch's base) a
  table wider than the bubble's budget (the pane x 0.78 less the bubble's inset) first narrows its wider columns to one
  common level, none under its longest word (in the style it is drawn in) or 72 pt; past those floors it scrolls. This
  branch ports main's version. Header cells semibold on a tinted ground; every cell a hairline
  border; alignment from the separator. A table narrower than the bubble takes its own width; a wider one scrolls
  sideways inside the bubble and never widens it. Cells read inline Markdown as a sentence does.
- VoiceOver: the table is one element: "Table: <headers>", then each row as "<header>: <cell>, ..." (empty cells
  skipped, a cell with no header read bare), joined by ". ". A chat bubble's label reads the message with each table
  read that way (messageSpoken), never pipe by pipe.
- Italics: the iPhone's text is the system's inline Markdown, so `*x*` and `_x_` are italic (and `__x__` bold). The
  board's pjInline does the same with explicit rules (an asterisk or underscore not inside a word).

## Finished means

1. A chat message with a Markdown table draws it as a table in the bubble (kept and pending messages alike), with the
   iPhone's sizing: columns capped at 200 dp times the text size, cells wrapping, a wide table scrolling sideways inside
   the bubble without widening it. A message without one draws exactly as before.
2. What counts as a table matches the board and the iPhone: a JVM test reads test-support/mdtable-cases.json and passes
   every chat case (tables found, text kept).
3. TalkBack reads a table as its rows ("Table: A, B. A: a1, B: b1"), never pipe by pipe; the bubble's Copy text and
   other actions stay.
4. `*italic*` and `_italic_` draw in italics, and `__bold__` bold, with the board's word rules (snake_case and 2*3*4
   stay as typed); unit-tested.
5. Seen on the emulator: a narrow table, a wide one scrolled, light, dark and 1.5x; the checks count their own wrong
   answers.

## Decisions

- The parsing is a port of the iPhone's (BoardLogic.swift), in a new board/ChatMarkdown.kt, chat rules only (`room`
  is the iPhone's room-post reading; Android has no room bubbles drawing Markdown).
- Kotlin strings are UTF-16 and `|`, `-`, `:` and the backtick are single units, so splitting by Char is splitting by
  code point (the iPhone's #9639 Character trap does not arise). JavaScript's trim set is listed by hand (Kotlin's
  trim() differs: it keeps U+00A0, U+2007, U+202F and drops U+001C-U+001F).
- The table is a custom Layout whose size depends only on its cells (the iPhone's TableCellsLayout and Angel's #9619
  call), inside horizontalScroll, which gives a narrow table its own width and a wide one the bubble's.
- A bubble with a table is one TalkBack stop that says the message with tables read as rows (ChatMarkdown.messageSpoken)
  and carries the bubble's actions; its links are offered as "Open link to <host>" actions there, as the iPhone's bubble
  does, because the pieces' own link stops are cleared with the pipes. A message without a table is unchanged.
- Kano's #10443 (merged, 92c49856f6) gives the bubble a label saying who and when. Its words now come from
  ChatMarkdown.messageSpoken (the same words as before for a message with no table), so a table is read as rows there.
  The bubble sets that one label on its own node, beside its actions, and clears its pieces on a node inside it, so the
  label and the actions are never on a node that also clears (which would leave which label wins to modifier order).
- Italics follow the board's regexes (pjInline), which agree with the iPhone's system reader on ordinary text; the
  edge cases where Apple's CommonMark reader differs (nested or intraword emphasis) are named, not chased.

Weakest part: TalkBack is read from the layout dump, not heard on a device, and the links in a table message become
actions rather than stops (a deliberate difference from the rest of Android's bubbles, matching the iPhone). Column
widths are the iPhone's rule, but measured with Android's fonts, so a table wraps at slightly different words.

## Verified

- The entries up to 41da491fda below were made before the squash onto f5af530cba (Johnny's #10492): those shas are not
  in this branch; they record how the code got here. What holds for this branch is the last entry.
- At 24f1d1d386 (before the rebase): Gradle 884/0; device CHECKS_WRONG 0, FATAL 0, but the shots showed words split
  inside narrowed columns ("Sectio n", "Tuesda y"). A diagnostic run logged the widths: those columns were at their own
  natural width (72.8 and 77.0 dp), not narrowed, so a cell laid out at exactly its intrinsic width wrapped its last
  letter. Fixed at 35610c22fd (one pixel over each cell, floors measured in the drawn style): 884/0, CHECKS_WRONG 0,
  no split word in any shot.
- Rebased onto 92c49856f6 (Kano's #10443), the fix now c46c32cfd9, at 7a8210a501: Gradle 885/0; device CHECKS_WRONG 0,
  FATAL 0; the table bubble is one TalkBack stop, "Dana, 4:40 AM: The two drafts, side by side:\nTable: ...".
- Review round 1's fixes (italic word characters written out ASCII, link actions on bubbles without CopyMenu, bold
  floors measured SemiBold as drawn) at 36b814930f: Gradle 885/0; device CHECKS_WRONG 0, FATAL 0.
- Review round 2's fixes (a link inside emphasis stays a link; a row CopyMenu has no text for offers its table links on
  the bubble) at 90463059c2: Gradle 885/0; device CHECKS_WRONG 0, FATAL 0.
- Review round 3's fixes (an italic around a bold run, as the board; the table bubble merges its node so TalkBack
  stops on it by rule; the device script counts a missing dump as wrong and never reads an earlier run's) at
  41da491fda: Gradle 885/0; device CHECKS_WRONG 0, FATAL 0; shots in android/evidence/tables-8046. Review loop: 4
  rounds, converged (round 4 NITs only).
- Squashed onto android-shell-8046 at f5af530cba (Johnny's #10492) as e2e3948ace (old tip 459fc38d49), then review
  rounds 5 to 11 and three device runs: at 5a43fe3590 the six maximum-size tables crashed the app (32 custom actions)
  and the sending table's words sat on a child; at 123d5fce3b it still crashed (Compose throws at 32, not past it); at
  e9d473ab0f no crash, the sending table right, and the big-table checks wrong only because the fixture's long line
  hid the tables.
- At 812e6bf913: Gradle 893/0; device CHECKS_WRONG 0, FATAL 0 (every check above, plus the sending table on its row's
  stop, and six maximum-size tables adding 20 ms to the first draw, 742 against 722 ms; scrolling 50th percentile
  22 ms, 90th 34 ms); shots in android/evidence/tables-8046.
- Review loop: 11 rounds, converged: false. Splinter's cap is 8 (m8970); rounds 9 to 11 ran only while the device
  crash (32 custom actions) was open, and round 11 found nothing new in the code. Deferred: no automated test of the
  table bubble's semantics tree (round 8: only the device dumps check it; a Robolectric compose test is the follow-up);
  row height from minIntrinsicHeight (round 2: measured at the width it is laid out at, no clipping in the 1.5x shots);
  NITs (an unpaired backtick inside an italic keeps it literal; scroll state resets when a row leaves the list; no
  scroll indicator on a wide table, where the iPhone flashes one; `__init__.py` draws bold "init", as on the board).
- Held local on 2026-12-08 at a35f68a33b by Liu Kang's order (m9043: Johnny's filemenu-8046, then Kano's pendread,
  then this). Rebased onto android-shell-8046 at 14ef0abd6d (Kano's #10578 merged; old tip tagged locally): the runs
  above were at shas the rebase rewrote, so they are history, not evidence for this head. SentRow now uses Kano's
  Chat.pendingSpoken label: on the bubble for a plain message, on the row's Box (with the links) for a table.
- Post-rebase review loop: 2 rounds, converged. Round 1 (two WARNINGs: the evidence named a sha the rebase rewrote, and
  the device check passed a sending label with any prefix; no unit test of a sending table's label) fixed at
  8505b67686 (run.sh wants "You" first, ChatLogicTest.pendingSpokenReadsATableByItsRows, and the device run below);
  among its NITs the sending row's links held back two action slots it does not use (now linkRoom(0)). Round 2 NITs
  only.
- At 8505b67686: Gradle 895/0; device CHECKS_WRONG 0, FATAL 0 (every check above; the sending table's one node starts
  "You: "; six maximum-size tables add 75 ms to the first draw, 727 against 652 ms; scrolling 592 frames, 50th
  percentile 21 ms, 90th 32 ms); shots in android/evidence/tables-8046.
- Accepted differences from the iPhone: a link inside emphasis draws as an ordinary link (not italic, bold or struck
  through: a link carries no style of its own here; before this slice the whole run was styled and the link was plain
  text, so `**[docs](url)**` now links and loses its bold); a message's text pieces are read as drawn (marks gone),
  where the iPhone's messageSpoken reads them raw; an italic around a link whose words hold its own mark
  (`_see [my_doc](url)_`) stays literal (the board holds links first and italicises it); a column is one
  pixel wider than its widest cell (the measured wrap fix), so a table that fits to the pixel narrows a pixel early.
  `5 * 3 * 2` italicises " 3 " (the board's rule; the iPhone's CommonMark reader keeps it literal). The column cap grows
  with the font scale linearly, while Android 14's text grows less past 1.3x, so at the largest sizes a column holds a
  few more words a line than on the iPhone. Columns run left to right in a right-to-left language too (cells placed
  absolutely; the iPhone's layout flips them). `*a**` stays literal (a closing star never stands before another, so
  `*a **b** c*` reads as the board draws it; the board itself makes `*a**` italic "a" and a star).
- On Johnny's #10492 (file messages got the long-press menu): CopyMenu offers a table message's links with whatever
  the menu offers, on text bubbles and on the words above file cards, so a bubble's own set never replaces the menu's
  actions. A message still sending has no CopyMenu: its bubble gives its label and links to the row's clickable Box,
  which is its one TalkBack stop with the long press and retry: that Box carries the table's spoken words and links
  itself and the bubble inside says nothing (Compose reports the unmerged tree, so words merged up from a child stay on
  the child in a dump and its links where nothing focuses them; the first device run at 5a43fe3590 showed it).
- Android takes at most 32 custom actions on one element and crashes past it when anything reads the screen (the
  device run's six maximum-size tables, about sixty links each, crashed the fixture at 5a43fe3590). Link actions fill
  only the room the menu's own actions leave (ChatMarkdown.linkRoom); links past that are not offered as actions.
  Compose 1.7.3 throws once a list reaches 32 (its check is size < 32), so the room is 31 (the run at 123d5fce3b
  crashed with exactly 32).
- Cost (round 5): a message's pieces, spoken words and links are read once and kept by text, as the iPhone's
  keptBlocks (kosmos#9639 measured 470 ms to speak and 260 ms to draw a maximum-size table without them), and a
  table's column floors are kept by table, text size and style. run.sh records the launch time and scrolling frame
  times of six maximum-size tables (the fixture's "bigtable").
