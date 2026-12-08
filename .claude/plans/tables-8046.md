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
  wrap inside that; each row as tall as its tallest cell. Header cells semibold on a tinted ground; every cell a hairline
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
- A bubble with a table is one TalkBack stop that says the message with tables read as rows (Chat.messageSpoken) and
  carries the bubble's actions; its links are offered as "Open link to <host>" actions there, as the iPhone's bubble
  does, because the pieces' own link stops are cleared with the pipes. A message without a table is unchanged.
- After Kano's #10443 (the bubble's label says who and when) merges, its words come from Chat.messageSpoken so a table
  is read as rows there too; done in this branch's rebase onto it.
- Italics follow the board's regexes (pjInline), which agree with the iPhone's system reader on ordinary text; the
  edge cases where Apple's CommonMark reader differs (nested or intraword emphasis) are named, not chased.

Weakest part: TalkBack heard on a device or only read from the layout dump, and the links in a table message becoming
actions rather than stops (a deliberate difference from the rest of Android's bubbles, matching the iPhone).

## Verified

- (to be filled from the build and device run)
