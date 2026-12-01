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
- Three shared cases (a pipe, a dash and a backtick followed by U+0301), checked against the board's pjRich, pjBody and
  pjProse: 4/4.
- Room logic suite on the new parser 1095/1095. CONTROL: the same suite against #9643's parser (run-room.sh given that
  worktree's sources) fails exactly 5 checks, all in the new cases; the dash case passes on both (the old code rejected
  it too), kept as a parity pin.
