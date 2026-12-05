# growgap-7817: the box-growth check measures what kosmos#7817 asks

**Card:** kosmos#7817 (Josh 11-02: "every time the box wraps to a new line the conversation behind it jumps").

## Finished looks like
`ChatOpensAtNewestUITests.testComposerGrowingInAVariedLongChatKeepsTheNewestOnScreen`, on the UIKit list (the list a
phone opens since kosmos#9857), fails if the newest message moves against the box as the box grows, read after every
three words so each wrap is read, and its after-send assertion holds for a sent message taller than the space between
the bar and the box.

Run it: `TEST_RUNNER_KOSMOS_UI_PLUS=1 TEST_RUNNER_KOSMOS_UIKITLIST=1 xcodebuild test ... -only-testing:KosmosUITests/ChatOpensAtNewestUITests/testComposerGrowingInAVariedLongChatKeepsTheNewestOnScreen`.
Without TEST_RUNNER_KOSMOS_UIKITLIST=1 it opens the lazy list, which no phone opens now: there the gaps are printed and
not asked.

## What changes (test only, no app code)
1. Type the same text three words at a time and, after each, once the box and the newest have stopped moving, check the
   newest still exists and read the gap between its bottom and the box's top; on the UIKit arm every gap must equal
   the first within 2 pt. Before, the check asked only that the newest was somewhere on screen once the box had grown.
2. After the send, once the message and the box have stopped moving: the sent message is 12 lines, taller than the
   space between the bar and the box, so its top is under the bar by design. Asked instead: its bottom on screen above
   the box (both arms), and on the UIKit arm its bottom at the same distance above the box as the newest held while
   typing, within 4 pt either way (measured 12-05: 62 before the send, 62 after). The working line takes no row of its
   own (ChatView's WorkingStrip draws it in that space), so it changes nothing; its frame is printed. A whole-message
   check for a message that fits was dropped: on the 17e 12 lines never fit, so it could never run.

## Evidence (card comments 12-04 23:09 to 12-05 00:46)
- UIKit list (TEST_RUNNER_KOSMOS_UIKITLIST=1), main, iPhone 17e, iOS 26.5, 12-04: 4 of 4 pass with the check as it then
  was (one read per long piece), gap 62 pt at every read; recorded frames: 0 blank frames in 2742. The per-three-words
  reads are measured in the 12-05 runs below.
- UIKit list, branch at d2deb70e3a (before the settle reads and the after-send gap check), 17e, 12-05 01:45: pass; gap 62 pt at all 21 reads (box 22 to 130 tall); after the
  send the message ends 62 pt above the box.
- Lazy list, same phone, recorded frames: blanks about 1 s on the first wrap (13 blank stretches). No phone opens it now
  (kosmos#9857), which is why the gap is asked on the UIKit arm only.

- UIKit list, branch at e4f135a351, 17e, 12-05 02:17: pass; gap 62 at all 21 reads,
  end gap after the send 62; the working line drawn at 427-443, inside that space.
- Control, lazy list, same build and phone: gaps 90 to 103 pt as the box grows (printed, not asked), so a read can see a
  shift of this size; on the UIKit arm a 13 pt shift would fail the 2 pt check.

## Weakest premise
XCUITest frame reads are slower than the screen; a jump shorter than a read would pass. The check has not been run red
on the UIKit arm itself; the lazy arm's printed shift (above) is the control that a read can see one. The frames above are the
stronger evidence; this check guards the steady state after each line.

## Not run in CI
ChatOpensAtNewestUITests is outside ui-sample.sh (its 260-message chat times out CI's UI queries); it runs alone on a Mac.
