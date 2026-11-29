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
- Each other id must be a post of THIS room, or nothing is posted (live route); the outbox drain keeps only this
  room's (messages records nothing else). Up to 20 ids in all. A repeat, or the quoted id again, is recorded once.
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
- Mac: server.multicite-9422, server.roomread-uncited-4926 (36), fixture-discipline and engine.reachable (28) pass.

## Weakest premise
That agents will use the list form. The hint is the only place it is taught; `kosmos post --how` and the CLI usage
lines do not mention it yet. If agents keep sending separate replies, nothing is worse than before.
