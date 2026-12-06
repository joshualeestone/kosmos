# gotoid-9644: the message list learns "go to this row, centred" (kosmos#9644 step 2)

## What finished looks like
`ChatList` (the UIKit message list agent chats use) has an input beside `newest`: go to a row by its id and put it in
the middle of what shows. It works for a row that has not been drawn yet, at any text size, and leaves the reader where
the list then is. Nothing a person can reach passes the input yet; project rooms will (step 3, a reply's header and a
search result). So this step cannot change what anyone sees today.

## Design (Angel's of 12-01, confirmed 12-04 in Fleet Builders, m9629)
- Lay the list out first, then move, then measure the row again once it is drawn, and move again if it shifted (four
  moves at most). A row not drawn yet has only an estimated place; at a large text size the estimate is far off.
- Never `scrollToItem(.centeredVertically)` on a row that is not drawn.
- The arithmetic is `Board.centredOffset` (BoardLogic, so the logic suite tests it): the middle of what shows between the
  bars; a row taller than that shows from its top; near either end the list goes as far as it can.
- After the move: the reader is at the newest or not by where the list is; the list holds the row itself (not the top
  row on screen); only the very end counts as the newest until the person scrolls (`heldByFocus`, the rule an assistive
  focus already uses), so a row left a few points above the end is not pulled back.
- A finger on the list is never moved: the ask is dropped. An id no row has changes nothing.
- A row that can only be reached by going to the end leaves the reader at the newest, by the usual slack, so new
  messages are followed again; only when the last measure agreed with where the list is, else the row is held.
- An ask replaces one still kept for a list with no room, and so does a jump to the newest.
- A list made with the input already set does not go there (as with `newest`: a list made again mid-chat must not
  replay an old ask), and the counter's first ask is 1 or more. A step 3 caller must bump the counter on a list that
  exists. A list with no window or no room yet keeps the ask and runs it from its first layout that has room.
- "What shows" starts under the top bar: the list's own 12 pt above its first row is not a bar.
- Asked in the same update as a jump to the newest, the go-to runs second and wins.

## Rejected
- Animating the move: the measure-again loop needs the list to rest between passes; an animated scroll reports its end
  late and other code reads moves without a finger as the person's. A room can flash the row to show where it landed.
- A second list type for rooms: the plan on the card moves rooms onto this one.

## Also here: the focus test that races a clock (kosmos#9811)
`A11yFocusUITests.testAFocusRightAfterAJumpToTheNewestIsNotFollowed` posts its focus 0.3 s after a jump by `asyncAfter`,
and the rule it tests ends 1.0 s after the jump. A main thread held up 0.7 s turns it into a focus the list should
follow (hosted Mac 12-04: moved 811, both tries). The Debug hook now reads the clock when the block runs; later than
0.9 s, it jumps again (three times at most) and the report says how late the focus was. The rule is untouched. Same file,
so it rides here and costs no hosted Mac run of its own.

## Tests
- Logic (`ios/LogicTests/main.swift`): ten checks of `Board.centredOffset` (the tall-row branch is covered here only: no sample row is taller than what shows).
- UI, `GoToRowUITests` (6, UIKit list): two controls (a go-to told to move nothing leaves the row off screen; one
  allowed a single move on estimated places misses the middle); a row
  above the screen ends within a point of the middle and is not pulled back; the same at Accessibility Large, where the
  row must be taller than at the usual size (so the launch argument reached it) and a row taller than what shows must
  start at its top (no sample row is, so that arm has not run); from up the chat, the 3rd row from the end brings the
  list down with the reader at the newest (within the usual 40 pt of the end); an id no row has moves nothing.
- Debug only: `KOSMOS_SAMPLE_GOTO`, `KOSMOS_SAMPLE_GOTO_MODE`, `KOSMOS_SAMPLE_GOTO_PASSES` (0 and 1 are the two
  control arms).

## Measured on the simulator, 2026-12-04 (iPhone 17e, iOS 27, UIKit list, one simulator)
- After review 2 (11:38 to 11:41 CST): `GoToRowUITests` 6 of 6 with the same numbers as below, the one-move control at
  86 pt off; `A11yFocusUITests` 14 of 14, focus 308 ms after the jump. Below: the first run, 11:16 to 11:21, before review 2.
- The five tests then written: 5 of 5. A row above the screen: off 0, moved 1062, not pulled back. At Accessibility
  Large: the row is 142 pt tall against 68 pt at the usual size (so the size reached it), off 0. From up the chat to the
  3rd row from the end: moved -1250, at the newest. A go-to told to move nothing: the row stays 1165 pt off.
- One move only, by hand: off 86 at the usual size; off 375 and off screen at Accessibility Large. So measuring again is
  what puts the row in the middle; that arm is now the sixth test.
- `A11yFocusUITests` with the repaired hook: 14 of 14; the changed test reported its focus 309 ms after the jump, no jump
  made again. The retry itself did not fire on this Mac.

## Not shown
- A real reply header or search result ending up centred: nothing passes the input yet.
- A go-to while an animated scroll made without a finger is running (a tap on the status bar): the list is stopped in
  place first, which toNewest found unreliable for such a scroll; not measured here.
- VoiceOver's focus after a go-to (left alone for one second, as after a jump to the newest; not tried with it on).
- The kept ask (a list with no room yet): no test makes a list in that state.

- The focus test's retry, forced by hand (12:09 CST): a throwaway copy of this branch with a 0.8 s stall before the
  first delayed block, never committed. The test passed and reported "focus 314 ms after the jump, 1 jumps again,
  moved 0". So one late focus is caught and the jump made again. Not tried: three late tries in a row.

## Weakest premise
That four moves are enough for the row's place to settle. Each pass draws only the rows then on screen, so it should
settle on the second; the trace line records the number of passes and whether the last measure agreed, and the UI tests
read "off" (0 at both sizes on 12-04). A chat with much taller rows than the sample's is the case not tried.

## Files
`ios/Kosmos/ChatList.swift`, `ios/Kosmos/ChatView.swift` (Debug trigger only), `ios/Kosmos/BoardLogic.swift`,
`ios/LogicTests/main.swift`, `ios/KosmosUITests/GoToRowUITests.swift`, `ios/tools/ui-sample.sh`.
