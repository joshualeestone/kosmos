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
- Logic (`ios/LogicTests/main.swift`): eight checks of `Board.centredOffset`.
- UI, `GoToRowUITests` (4, UIKit list): a row above the screen ends within a point of the middle and is not pulled back;
  the same at Accessibility Large; the 3rd row from the end goes to the end; an id no row has moves nothing (the
  control for "moved").
- Debug only: `KOSMOS_SAMPLE_GOTO`, `KOSMOS_SAMPLE_GOTO_MODE`, `KOSMOS_SAMPLE_GOTO_ONEPASS` (one move on estimated
  places, to measure by hand whether the measure-again loop changes the landing; no test claims it until measured).

## Not shown
- A real reply header or search result ending up centred: nothing passes the input yet.
- Whether the simulator's Accessibility Large reaches the app's rows (the app's own text size, kosmos#9832, is not on
  main); the test's note prints the row's height so it can be read.
- VoiceOver's focus after a go-to.

## Weakest premise
That four moves are enough for the row's place to settle. Each pass draws only the rows then on screen, so it should
settle on the second; the trace line records the number of passes, and a UI test that reads "off" above 1 pt would show it.

## Files
`ios/Kosmos/ChatList.swift`, `ios/Kosmos/ChatView.swift` (Debug trigger only), `ios/Kosmos/BoardLogic.swift`,
`ios/LogicTests/main.swift`, `ios/KosmosUITests/GoToRowUITests.swift`, `ios/tools/ui-sample.sh`.
