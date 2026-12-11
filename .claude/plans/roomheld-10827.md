# roomheld-10827: take back "has not got it yet" once the post arrives (kosmos#10827)

Addresses #10827.

## Finished looks like
- After a room post whose receipt says "<agent> has not got it yet", the room's status line changes within one room read (5 s) of the agent being given the post: "<agent> has it now." (plus the still-waiting clause if others still wait).
- A newer line in that status region (another post, a reply strip) is never replaced by an older post's news.
- A post that was missed (dropped after a day) never reads as "has it now"; the post itself says it was missed (kosmos#10782).

## What the bug is
The receipt sentence for a room post goes to `#pj-room-say`, the room's status live region, once, when the server answers the post. With kosmos#10782, an agent with a question open is held; the sentence then says "<agent> has not got it yet; Kosmos passes it on as soon as it can." Nothing ever rewrites it, so after the hold is released and the post delivered, the line still says it has not arrived (measured on 0.8.58 by Splinter).

## Design
- `pjPostSend` remembers `{ project, id, held, said }` (`pjHeldSayFrom`) when any outcome is `held` and the delivery carries the post id.
- `loadRoom` (polled every 5 s while the room is open) calls `pjHeldSayCheck(body.rows)` right after a successful read, in both the search and the window branch, before the early returns that paint nothing.
- `pjHeldSayNext` (pure) reads the post row's `waiting`/`missed` lists, which the /room route derives from what personhold keeps now (kosmos#10782). Agents that left `waiting` and are not `missed` are reported "has it now"; the rest keep the held clause from `pjReceiptSentence`.
- `pjRoomAnnounce` records the last text it was given (`PJ_ROOM_SAY_LAST`); the check runs only while the line is still the one this receipt wrote.

## Rejected
- Clearing the line on the next room paint: loses the useful news, and says nothing to a screen reader user that it arrived.
- Server push of a delivery event: the room already re-reads every 5 s, and the row's `waiting` list is the single source of truth already shown under the post.

## Not in scope
- The iPhone shows the server's `ambiguousNote` under its own box and has the same staleness; iOS code needs Liu Kang's go-ahead, so it is reported, not changed here.

## Tests
- `web.post-receipt.test.js`: pure transitions (delivered, partly delivered, missed, not in read, nothing held) and a wiring test that drives `loadRoom` with a stub room read. Negative control: removing the hook in the window branch turns the wiring test red.
