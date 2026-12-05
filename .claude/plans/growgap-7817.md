# growgap-7817: the box-growth check measures what kosmos#7817 asks

**Card:** kosmos#7817 (Josh 11-02: "every time the box wraps to a new line the conversation behind it jumps").

## Finished looks like
`ChatOpensAtNewestUITests.testComposerGrowingInAVariedLongChatKeepsTheNewestOnScreen` fails if the newest message moves
against the box as the box grows line by line, and its after-send assertion holds for a sent message taller than the
space between the bar and the box.

## What changes (test only, no app code)
1. After each piece typed, read the gap between the newest message's bottom and the box's top; every gap must equal the
   first within 2 pt. Before, the check asked only that the newest was somewhere on screen once the box had grown.
2. After the send: the sent message is 12 lines, taller than the space once "Dana is working" sits under it, so its top
   is under the bar by design. Asked instead: its bottom on screen, just above the box (no more than 120 pt between, the
   working row and the time), and its whole frame only when it fits.

## Evidence (card comments 12-04 23:09 to 12-05 00:46)
- Main, new list, iPhone 17e, iOS 26.5: 4 of 4 pass, gap 62 pt after every line; 0 blank frames in 2742.
- Control: the old lazy list blanks about 1 s on the first wrap (13 blank stretches). Moot for the product: #9930 removes
  the switch back to it.

## Weakest premise
XCUITest frame reads are slower than the screen; a jump shorter than a read would pass. The frames above are the
stronger evidence; this check guards the steady state after each line.

## Not run in CI
ChatOpensAtNewestUITests is outside ui-sample.sh (its 260-message chat times out CI's UI queries); it runs alone on a Mac.
