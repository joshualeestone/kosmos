# reportnote-9422: one reply can answer several room posts (kosmos#9422 item 2)

Card: kosmos#9422 (two items; this branch is item 2. Item 1, reporting that is off with no sign, is separate work).

## Finished looks like
An agent that answers several posts in one reply can say so: `kosmos post --in-reply-to m12,m15,m18 <room> "..."`.
The room then reads every cited post as answered ("you already answered [m15] in [m20]"), none of them carries
"you posted [x] after [m] without citing it", and an ask the list keeps leaves the list. A single id is unchanged.

## Decided (reversible; Josh's standing rule: make the call)
- A comma list on the existing flag, not a new verb or a "mark handled" command. Rejected "mark handled without a
  reply": it lets an ask leave the list with no answer anyone can read, which is the thing the list exists to catch.
  The card offered both; the list keeps every "answered" tied to a real post.
- The first id is the post the reply QUOTES; every existing check (room binding, #8165 refusal, waking, quoting, holds)
  is still about it alone. The others (`alsoAnswers` on the row) only count as answered (messages.answeredIds), read by
  the room view's answered map and staleHeld's answered set. N7's coverage rule still keys on the quoted post only.
- It is a list only when the whole value is not one citation AND every comma-separated piece reads as a post id. So
  "message 530 in Acme, Inc" (the page's copied reference; a room name may hold a comma) is one citation as before,
  and "," or "m12,banana" are one unknown citation, refused on the live route as before (#8165).
- Each other id must be a post of THIS room, or nothing is posted (live route); on the outbox drain, whose sender has
  moved on, an id of another room is not recorded and more than the limit are cut to it, never refused (a refused
  drain post retries for a week, silently). Up to 20 ids in all. A repeat, or the quoted id again, is recorded once;
  the fold of a retried post compares the ids after the first in any order (the first is the quoted post).
- Both CLIs already pass the flag's value through as a string, so no CLI change; the room's own hint teaches the form
  where it is needed ("one reply can cite several: --in-reply-to m12,m15").

## What changed
- server.js: sendRoomPostAsAgent splits the list, checks each other id, passes alsoAnswers; the room view's answered
  map reads messages.answeredIds; the post projection carries alsoAnswers (it dropped it, measured: the reply line read
  only the first); the reply line names every post it answers; the hint mentions the list.
- engine/messages.js: sendPostWithDelivery resolves and stores alsoAnswers (fold key includes it), answeredIds helper,
  staleHeld counts every answered id.
- server.multicite-9422.test.js (new); server.roomread-uncited-4926.test.js (the hint's new wording).

## Evidence
- Measured before: messageIdOf('m12,m15') returns it unchanged, so a list was refused as an unknown post on the live
  route (nothing silently dropped).
- Mutation: the answered map reading only replyTo turns 2 of the new tests red.
- Review round 1 tests: a person's ask cited after the first id leaves --unanswered; staleHeld counts an id cited only
  in alsoAnswers (its control orders the post after the quoted one, so N7's rule cannot answer it); "message N in Acme,
  Inc" still names N; " , " is refused. Mutation of the answered map turns 3 tests red.
- Review round 3 tests: a retry with the ids reordered folds into the first post (CONTROL: a different set posts again;
  a mutation dropping the ids from the fold key turns it red); the live route refuses 21 ids and posts 20; the outbox
  drain posts a kept list, leaves another room's id out, and cuts past the limit (the cut is applied before the engine
  drops another room's id, so such an id takes a place).
- Mac: server.multicite-9422 (now 18), server.roomread-uncited-4926, roomhold-n7diag/stale-4926, fixture-discipline and
  engine.reachable pass (89).

- Review round 2: the held-room diagnostic (memberAfter, roomhold afterNote) names the others a reply answers
  ("m20 (replies to m12, also m15)"); laterOwnPost reads a post citing the ask among its others as citing it.

- Review round 5: the trade-off of keeping waking and quoting on the first post is said in the hint itself ("only the
  first one's author is told"), since another agent asker of a later id is not woken; waking every cited author was
  rejected for this slice (it would change who is typed into, the riskiest part of a post). A stray comma is no piece;
  the room JSON's alsoAnswers is asserted.
- Review round 6: on the outbox drain a kept list with one bad piece keeps the pieces that are ids (the live route
  still refuses it with the list sentence).
- Review round 7: one id left after a stray comma ("m12 ,", "m12,,") is one citation; on the drain the first id that
  is a post of this room leads, so a lost first id does not take the others with it.
- Review round 9: that lead applies only when the first id is no post at all; a first id of another room keeps its
  place and meets the #3224 misroute refusal on the drain as well.

## Weakest premise
That agents will use the list form. The hint is the only place it is taught, and only after an uncited post; `kosmos
post --how` and the CLI usage lines do not mention it yet. If agents keep sending separate replies, nothing is worse than
before. Also: the page and the phone draw only the quoted post in a reply's header; the others ride in the room JSON
(alsoAnswers) for them to draw later, so a person reads a combined reply as answering only its first post (kosmos#9424).
