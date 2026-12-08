# phoneinvitedas-10515: kosmos#10515 item 1 and the block-toast follow-up (phone)

## Why
#10506 made the board show an outside row under the owner's label (invited_as) and find it by that label. The phone never read invited_as, so the same row still read "someone who joined" there and phone search could not find it by the label. The phone's block toast also used the sender's raw name.

## Calls
- `Board.RoomRow.invitedAs`, read from the room route's `invited_as` (trimmed; blank or not a string is none).
- `Board.externalWho(row, fallback:)` mirrors the board's xWho exactly: the label stands in for a person with no name or with the joining fallback, never for an agent; otherwise it goes on the line beside the name. `Board.joinedFallback` is the joining side's string.
- RoomView: an outside row's name is `externalWho(...).who` (so the avatar's initial, the Block dialog and the reply line follow); the header shows the line beside "External", as the board's `.msg-ext-as`.
- `Board.roomFilter`: an outside row is found by the shown name plus the label, never by the explanation line, as the board's external arm of pjRoomFilterRows.
- Block toast: the name the Block dialog showed, its lower-case stand-ins sentence-cased, as the board's toast.
- The card's comment suggested the route's 200 `name`. Rejected: the board's toast uses the dialog's name, not the route's, so preferring the route's would make the phone differ from the web. What would change this: the board's toast switching to the route's name.
- Copy needs no change: the phone copies `Board.roomWords(row)`, the words alone.
- Report body keeps the sender's own name, as the board's (the label is private to the owner).

## Tests
ios/LogicTests/room: the board's own xWho cases, decoding, search arms, the toast name, and pins on the board's xWho, search arm, toast and X_JOINED_FALLBACK, plus server.js's fallback.

## Weakest premise
RoomView.swift and ProjectsView.swift are not compiled by the logic suite; only the iOS CI app build compiles them. The changes there are small (one name call, one Text in a ViewBuilder with a `let`, one line in block()).
