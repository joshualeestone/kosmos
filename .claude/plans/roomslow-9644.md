# roomslow-9644: a stopgap for a blank iPhone project room (kosmos#9644), and the keyboard drag (kosmos#9964)

**Finished looks like:** a room that holds posts and draws none repairs itself without a tap from more causes than the keyboard hold; after the person's own post the room is at the newest; a drag on the posts takes the keyboard down; a working room is never moved, rebuilt or bannered by any of it; the keyboard hold's own repair is exactly as on main.

**Why a stopgap:** the person reports blank rooms in a room that lives on another computer. The real fix is moving rooms to the UIKit list (step 3 of the card, another builder's). This rides build 84 until then.

**What changes (ios/Kosmos/RoomView.swift):**
1. `roomBlankLook` is also asked when posts first arrive, when the thread appears with posts held, on each new newest post, and when the keyboard has gone down. Added looks wait out the opening, stand down while the person's own bubbles are pending, wait for a rebuild's own look, and must find the blank twice before rebuilding. The limit of two rebuilds is unchanged and shared.
2. After the person's own post the room keeps to the newest until it has been there once, they scroll, or 20 seconds pass (`Board.ownSendPullsToEnd`, iOS 18 and later).
3. `.scrollDismissesKeyboard(.interactively)` on the room's list.
4. Debug-only sample switches (`KOSMOS_SAMPLE_ROOM_SLOW`, `KOSMOS_SAMPLE_ROOM_NOLOOK`), `RoomSlowArrivalUITests`, one test added to `RoomKeyboardUITests`, logic checks and source pins, the runner's class counts.

**Weakest premise:** the cause. The staged case did not blank on the simulator, so the repair is unproven against the reported fault.

**Does not close #9644.** Closes #9964 once served.
