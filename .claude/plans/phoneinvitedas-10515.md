# phoneinvitedas-10515: kosmos#10515 item 1 and the block-toast follow-up (phone)

## Why
#10506 made the board show an outside row under the owner's label (invited_as) and find it by that label. The phone never read invited_as, so the same row still read "someone who joined" there and phone search could not find it by the label. The phone's block toast also used the sender's raw name.

## Calls
- `Board.RoomRow.invitedAs`, read from the room route's `invited_as` (trimmed; blank or not a string is none).
- `Board.externalWho(row, fallback:)` mirrors the board's xWho exactly: the label stands in for a person with no name or with the joining fallback, never for an agent; otherwise it goes on the line beside the name. `Board.joinedFallback` is the joining side's string.
- RoomView: an outside row's name is `externalWho(...).who` (so the avatar's initial and the reply line follow); the label's line is drawn on its own row under the name, wrapping, as the board's `.msg-ext-as` wraps. The Block dialog names `externalWho(row, fallback: "this person").who`, the same as the toast and as the board's dialog.
- The run key (`RoomRow.sender`) for an outside row now includes the label, so two guests who share the joining fallback are never one run under the first one's name.
- The label's line is drawn with the name, on the first post of a run, as the phone already draws the name and the External tag; the board draws it on every row because it never runs outside rows together. Since the run key carries the label, a run never spans two labels.
- A known difference, kept on purpose: the phone's reply header and its "also answers" jumps take the shown name, so a post answering a labelled guest names them by the label; the board's reply header (pjReplyWho) names them by the sender's own name. The phone's reads as the row above it does; the board's is the one to change, noted on kosmos#10515. (The phone offers no Reply on an outside message, so its composer never replies to one.)
- Residual: two different guests with no label who both post as the joining fallback still share a run key, as before this change (the board gives every outside row its own header).
- The long-press sheet's Block row reads "Block this person" for a guest with no name and no label (it was "Block Someone outside"), matching the dialog it opens.
- The DEBUG sample room's block removes rows by the run key (sender name plus label), no longer by the sender name alone.
- The RoomView comment above displayName and the roomFilter header now say the name comes from externalWho.
- `Board.roomFilter`: an outside row is found by the shown name plus the label, never by the explanation line, as the board's external arm of pjRoomFilterRows.
- Block toast: the name the Block dialog showed, its lower-case stand-ins sentence-cased, as the board's toast.
- The card's comment suggested the route's 200 `name`. Rejected: the board's toast uses the dialog's name, not the route's, so preferring the route's would make the phone differ from the web. What would change this: the board's toast switching to the route's name.
- Copy needs no change: the phone copies `Board.roomWords(row)`, the words alone.
- Report body keeps the sender's own name, as the board's (the label is private to the owner).

## Tests
ios/LogicTests/room: the board's own xWho cases, decoding, search arms, the toast name, and pins on the board's xWho, search arm, toast and X_JOINED_FALLBACK, plus server.js's fallback.

## Weakest premise
That matching the board's name, line, run key and dialog fallback is the whole of parity: other phone surfaces that name an outside sender (notifications, the reply mention) still use the sender's own name. RoomView.swift and ProjectsView.swift are not compiled by the logic suite, only by the iOS CI app build; their lines are pinned by text in the room suite.
