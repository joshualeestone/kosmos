# roomheld-10858: the iPhone room says when a post is held for an agent, and takes it back (kosmos#10858)

## Finished looks like
- After posting in a room on the iPhone, a post the computer kept but holds for an agent (delivery.outcomes `held`)
  says so under the box, in the board's words: "Posted. Placed with Dana. Eli has not got it yet; Kosmos passes it on
  as soon as it can."
- Each later read of the room follows it: an agent in the post row's `given` "has it now"; in `missed`, "This did not
  reach <agent> within a day."; in none of the three, its clause goes with nothing claimed. The watching ends when no
  one is held.
- A later line under the box (another post, a refusal) is never replaced by an older post's news.
- A post that held nobody keeps today's line exactly (the @-word note or nothing): Josh's ruling that "Placed with ..."
  is noise when it is the whole story stands.

## Design (port of web pjHeldSayFrom / pjHeldSayNext / pjReceiptSentence, PR #10852)
- BoardRoom.swift: RoomRow gains `given`, `waiting`, `missed` (parsed from post rows). `Board.joinNames`,
  `Board.roomReceipt`, `Board.HeldSay`, `Board.roomHeldSay(body:note:names:)`, `Board.roomHeldNext(_:rows:names:)`,
  all pure.
- ProjectsView.swift (RoomStore): `heldSay` per room; a kept post sets the line from roomHeldSay before the room
  re-read; `heldSayCheck` runs after every real read, only while `notes[project]` is still the tracker's line.

## Decided
- Built on main, though #10852 (the server's `given`) is still open. Main already sends `waiting` and `missed`
  (#10782), so until #10852 lands an agent given the post leaves `waiting` and is in no list: its clause goes quietly
  (nothing claimed), and a missed post says so. Once the server sends `given`, the line says "has it now". Reversible;
  nothing to coordinate.
- Names in a receipt are in name order; the board keeps the answer's order, which a decoded dictionary does not have.
  Weakest premise: a reader comparing the phone and the board side by side sees the names in another order.
- The iPhone still shows no receipt for a post that held nobody (placed / not confirmed / could not be reached). Out of
  scope here; the card is the held line.

## Review 1 changes
- The @-word note follows the board's pjPostSend: dropped when said under the post (`noteIsHeld`), `pageNote`
  preferred over `ambiguousNote`. This also changes the line for a post that held nobody, to match the board.
- A held post whose answer names no post id still says the held line; only the following is skipped.
- `Board.roomHeldStep` decides each read (drop on a newer line, follow its own, keep while waiting); RoomStore is a
  three-line caller. `reset` clears the trackers.
- The Debug sample room never shows a held line (its send keeps no answer), so it never follows one either.

## Review 2 changes
- A held line keeps the search's "sent while searching" line under it (RoomStore.heldLine marks the held line).
- Note edge cases as the board: an empty ambiguousNote with a pageNote says the pageNote; an empty result says nothing.
- Deleting the held post drops its tracker and line.

## Review 3 changes
- `heldLine` is cleared at the next press and on delete; `Board.keepSearchLine` decides both places in the room and is
  tested with a stale marker.
- The held line and each change are spoken (onChange of heldLine), as the board's pjRoomAnnounce says them.

## Review 4 changes
- The held line is spoken only while the room is the screen shown (`visible`), like every other room speech. A line
  that lands after the person left the room is not spoken on the way back (the board speaks it regardless): deliberate.

## Tests
- ios/LogicTests/room (run-room.sh): the held line, two held with a note, no id, still waiting, a read without the
  post, given, missed, off the record, a mixed post (one given, one held, one could not), the tracker going on, the
  roomHeldStep's four cases, the note rule, the store's call, and parsing given/waiting/missed. 1355/1355. Guards perturbed red: given, waiting parse, owner check, headline, noteIsHeld.
- Whole app typechecked against the iOS 16 simulator SDK (control: a broken copy fails).
