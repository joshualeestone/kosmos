# iospins-11129: the iPhone shows and sets a room's pins (kosmos#11129, slice 1)

## The card

kosmos#11129: the iPhone shows neither a room's pins (kosmos#11035) nor a direct conversation's current decision
(kosmos#11115), and cannot set either. This slice is the ROOM half (the card's item 3). The direct conversation's half
(items 1 and 2) is a second slice: its server is PR #11128, not merged at the time of writing, so there is nothing on
main to build it against yet.

## What this slice does

1. **Logic (ios/Kosmos/BoardRoom.swift).** `Board.RoomPin`, `RoomPage.pins` read from the room route's `pinned`
   (server.js `pinnedOf`): kind, post id, who pinned it, and the post read through `parseRoom` itself, so it says what
   the thread says. Five at most, as the board's `pjPinsSet`; a repeated kind, or one the server's `roompins.KIND` would
   refuse, left out (so every pin shown can be unpinned).
   `roomPinRequest` / `roomUnpinRequest` (POST `/room/pin` `{ post, kind }`, `/room/unpin` `{ kind }`), and the board's
   own words (`pjPinRefusal`, `pjPinPost`, `pjPinKindWords`, "pinned by you").
2. **Store (ProjectsView.swift RoomStore).** `pins[project]` from the newest live read; `pin`, `unpin`, `repin`. Each
   updates the strip at once and then re-reads (the board does so for Unpin and Undo; its Pin waits for the read). `KOSMOS_SAMPLE_PINS=1` for shots.
3. **View (RoomView.swift).** The Pinned strip above the thread, in the archive and a search too, as the board: per pin its kind and who
   pinned it, then who posted and the post cut to one line, with Unpin beside it; a tap opens it to the whole post. Unpin gives an
   Undo for eight seconds (a token per Unpin, so an older timer never removes a newer Undo; an Undo on its way at the
   deadline is waited for). A pin whose post is gone says so and gets no Undo.
4. **Sheet (ComposerExtras.swift).** `MessageActionTarget.pin`, a "Pin to the top" row (run once the sheet has gone,
   as Reply), and the same as a VoiceOver action on the post. Only on a post of this room that is not archived.
5. **Design shots (DesignShotsUITests.swift).** The strip, the Undo line after an Unpin, and a room post's long-press
   sheet with Pin to the top, light and dark. CI only (no simulator on the fleet Mac), so neither new test has run yet.

## Decisions

- **Room first.** Rejected: building the direct-conversation half against #11128's branch. It would stack on an
  unmerged server and conflict with whatever review changes it. Changes my mind: #11128 merging before this one does.
- **The phone's pins are "the person"'s.** The app's requests carry `Sec-Fetch-Site`, so the server's `isViaScreen`
  records `by: "the person"`, the same as the board, and the strip says "pinned by you".
- **Left out on purpose:** moving VoiceOver focus to Undo after an Unpin, as the board moves keyboard focus. The Unpin
  is announced instead ("Unpinned Status.", plus "The Undo for X has gone." when it replaced another Undo).
- **A read in flight cannot undo a pin change.** Only a room read started after the latest pin, Unpin or Undo answer
  replaces the pins (the board accepts that race; the phone polls every five seconds, so it would show).

- **A gap under the "need you" banner** (Mona Lisa's design ruling on the first CI shots). While the banner shows, 8 pt of plain room
  sits above the strip, outside its background: in dark the strip's card filled in behind the banner's rounded corners.
  It follows the banner alone, as ruled, so a search bar, seal line or archive heading between the two also gets it below.
  Rejected: a condition naming each of those lines, which the next line added there would have to remember to join.

## Weakest premise

That 40% of the room's height is the right cap for the strip on a phone. It is the board's 40vh, measured from the
room's own height (which shrinks with the keyboard), and past it the strip scrolls. The design shots are where that
is judged.

## Tests

- `ios/LogicTests/run-room.sh` (the pins section: parsing, requests, refusals, words pinned to `web/index.html`, and the
  views' wiring by text). Mutation: with `page.pins = parseRoomPins` deleted, 4 checks go red.
- Every `ios/LogicTests/run*.sh` (31 runners) green; the node tests that read the iOS sources (22 files, including
  `server.ios-routes-6838.test.js`, which checks each request names a real route) green.
- `xcodebuild -target Kosmos` and `-target KosmosUITests` for the simulator SDK: build succeeded.
