# relayfold-11910: a "this is yours" relay the recipient already has is not sent (kosmos#11910)

## Finished looks like

A person posts a request in a room that plainly belongs to one member. Other members tell that member it is
theirs, citing the post with `kosmos msg --in-reply-to <postId> <name>`. The owner gets the first relay. A later
relay is not sent once they hold the claim, or while nobody holds it and another agent told them in the last 30
minutes, and its sender is told why and how to send something that is not a relay. No real conversation about
the post is refused without a way through, and a failed first relay never leaves the owner with none.

## Changes

- engine/messages.js: `relayAlreadyReached`, called in `sendWithDelivery` after the same-send folds and before the
  hourly valve; `RELAYS_IN_FLIGHT` (a relay being typed holds the next one, which waits and checks again);
  `pendingPostRow` (a post still being delivered can be cited); `relayHeld` on the refusals that mean they have it.
- server.js: the outbox drain drops a kept relay refused with `relayHeld`, and tells its sender in its own pane.
- engine/defaults.js: working rules 70, one sentence on relaying this way, paid for by trimming the list after the
  `kosmos claim --how` pointer (8 characters shorter than main on every platform); fingerprints pinned in
  engine/defaults.test.js; engine/doctrine-past.js regenerated.
- engine/claimguide.js: a paragraph on the refusals and what is never held back.
- engine/relayfold-11910.test.js, server.relayfold-11910.test.js: new.

## Decisions

- A relay is recognised by its citation, not its text. Reading "yours" or a post id out of message text would hold
  back real follow-ups. Rejected.
- Exempt: the post's author and members it names (they are the request, not relayers), the author as recipient,
  anyone who has spoken to the sender since the post, and a recipient who claimed and gave back.
- The already-told case applies only while nobody holds the claim; a claim by someone else is a disagreement the
  room settles, not a duplicate.
- Deferred to kosmos#11914: an age limit on the holder case, and a time limit on waiting for a relay in flight.

## Weakest premise

It counts only relays that cite the post, and agents learn to cite it from one sentence in the working rules. A
relay that does not cite it goes as before, and does not hold back the next one.
