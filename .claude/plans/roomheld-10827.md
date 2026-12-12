# roomheld-10827: take back "has not got it yet" once the post arrives (kosmos#10827)

Addresses #10827.

## Finished looks like
- After a room post whose receipt says "<agent> has not got it yet", the room's status line changes within two room reads (about 5 to 10 s) of the agent being given the post: "<agent> has it now." (plus the still-waiting clause if others still wait).
- A newer line in that status region (another post, a reply strip) is never replaced by an older post's news.
- A post that was missed (dropped after a day) never reads as "has it now"; the post itself says it was missed (kosmos#10782).

## What the bug is
The receipt sentence for a room post goes to `#pj-room-say`, the room's status live region, once, when the server answers the post. With kosmos#10782, an agent with a question open is held; the sentence then says "<agent> has not got it yet; Kosmos passes it on as soon as it can." Nothing ever rewrites it, so after the hold is released and the post delivered, the line still says it has not arrived (measured on 0.8.58 by Splinter).

## Design
- `pjPostSend` remembers `{ project, id, held, outcomes, note, said }` (`pjHeldSayFrom`) when any outcome is `held` and the delivery carries the post id; `outcomes` and `note` (the @-word note shown under the box) let an updated line keep the rest of a mixed post's receipt, headline first.
- `loadRoom` (polled every 5 s while the room is open) calls `pjHeldSayCheck(body.rows)` right after a successful read, in both the search and the window branch, before the early returns that paint nothing.
- The /room route adds a `given` list to the person's post rows beside `waiting` and `missed` (`personhold.roomStates`, one file read per agent). A post taken off the record altogether (drop, forgetProject, unreadable file) is in none of the three, so "given" is a fact, never inferred from a name leaving `waiting`.
- `pjHeldSayNext` (pure) reads those lists: `given` says "<agent> has it now."; `missed` says "This did not reach <agent> within a day." (the post's own wording); off the record says nothing about that agent and drops its clause (the line is cleared quietly when nothing true is left); agents still `waiting` keep the held clause from `pjReceiptSentence`.
- `pjHeldSayCheck` is wrapped so a throw ends the tracking instead of failing the room read.
- `pjRoomAnnounce` records the last text it was given (`PJ_ROOM_SAY_LAST`); the check runs only while the line is still the one this receipt wrote.

## Rejected
- Clearing the line on the next room paint: loses the useful news, and says nothing to a screen reader user that it arrived.
- Server push of a delivery event: the room already re-reads every 5 s, and the row's `waiting` list is the single source of truth already shown under the post.

## Known limits
- A post that missed an agent leads with "Posted, not to everyone." again, since it did not reach everyone.
- An agent can settle a held post by answering it by id before it is told (personhold's `tellOnce` then drops the entry instead of marking it told). Between two room reads that leaves the agent in none of the three lists, so the line is cleared quietly rather than saying "has it now". True, and rare; marking that path as told would change kosmos#10782's engine and is left out here.
- A post that scrolls out of the newest page of a busy room is not in the room's reads, so the line is not updated until the reader scrolls back to it or something else is said.
- Switching to another room leaves the status line as the last room wrote it (unchanged behaviour); the tracking waits for the person to come back and resumes, and ends at once if anything else was said meanwhile.
- One post is tracked at a time. A held post in another room replaces the tracked one, so the first room's line is no longer taken back when the person returns there. That line was already the older one, so this matches "a later announcement owns the line" (noted in Raiden's review of #10852).

## Not in scope
- The iPhone shows the server's `ambiguousNote` under its own box and has the same staleness; iOS code needs Liu Kang's go-ahead, so it is reported, not changed here.

## Tests
- `web.post-receipt.test.js`: pure transitions (given, partly given, missed, off the record, not in read, nothing held), wiring tests that drive `loadRoom` through both the window and the search read, and a throw test. Negative controls: removing either hook turns its wiring test red.
- `server.personhold-10782.test.js`: `given` is absent before telling, present after the turn-end telling and after a room read, and absent with the other two lists after a drop. Negative control: not pushing `given` turns it red.
- `docs/browser-checks/render-kept-post-10782.js`: in Chromium and WebKit, the person posts through the room's own box (the POST answered as held for Ada), the line says Ada has not got it yet, and it says Ada has it now within two natural room reads (12 s) of the route listing her as given. Measured: one read (3.9 to 4.9 s) in 7 of 8 configurations; the first WebKit page once took longer than 8 s, so the check allows two reads and prints the page's posting and watching state if it fails. This drives `pjPostSend`'s own tracking line; the node stub cannot type into the box.
