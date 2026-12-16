# androidheld-11317: the Android room says when a post is held for an agent

## Why

kosmos#11317, the Android half of #10858. When an agent cannot take a room post yet, the board and the iPhone say "<agent>
has not got it yet; Kosmos passes it on as soon as it can.", and take it back once the agent has it. The Android room said
nothing, so the post looked like one everybody had. Seen on an emulator with a fixture, 2026-12-16.

## What changes (android/ only)

1. `Rooms.postResult` reads `delivery.outcomes` (`heldSay`). As the board does, it skips a note the page says under the post
   itself (`noteIsHeld`) and prefers the page's wording (`pageNote`).
2. A post row keeps `given`, `waiting` and `missed`. `Rooms.heldStep` works out the line after each read that showed the room.
3. `RoomsPoller` follows one held post per room. A newer line is never replaced. Another computer forgets it.
4. The held line stays while the person types (other lines still go), as on the board and the iPhone: otherwise starting the
   next message would hide "has it now".
5. `RoomScreen` draws it as a polite live region, so TalkBack says it as it changes.

## Decided

- Names keep the order of the Mac's answer, as the board does. The iPhone sorts them, because its decoder loses the order.
- The names used are those of the room posted in, taken before the send: another room can be open when the answer comes.
- The new `Row` fields sit apart from the ones PR #11215 adds, so the two merge with no conflict. Tested merged with #11215 and #11236.

## Not done

- A post held and then deleted on the board keeps its line until the next post. The Android room has no delete of its own.
- Only the newest held post in a room is followed, as on the board.

## Weakest part

The fixture and the tests use the shapes `server.js` and the iPhone's tests show. No live board has held a post for this app.

## Done when

- The line shows, follows the post and goes, in the board's words. Each test fails with its rule removed.
- The whole Android suite passes, and the room is looked at on an emulator.
