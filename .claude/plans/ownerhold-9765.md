# ownerhold-9765: an owner's own post waits for the new key after a remove

Addresses kosmos#9765.

## Problem
When an owner removes someone, the owner's room says at once that new messages use a new key the removed person
does not have. The key changes only when the check after the remove comes back and rotates the room. Until then the
owner's `sendPost` sealed under the old key, which the removed person still holds. The other direction was already
covered: a removed member's posts to the owner wait for a check after the remove (#5191, holdForCheck).

## Change
- engine/fedseats.js `noteKeyHold` / `keyHeldByRemoved`: a remove on this screen records who was removed (a guest by
  edge, one of this account's computers by sealing key) and the room's epoch then. While the room has not moved past
  that epoch and they are still pinned, they may hold its current key.
- `sendPost`: in a sealed owner room with a key, while `keyHeldByRemoved`, the post is held (`holdPost`) with a room
  line saying why. It goes once the room has moved (or they turn out not pinned), under the key then in force; past the
  hour it is dropped with the existing note. Fail closed: a check that fails, or comes back without rotating (the
  coordinator's list lagging the revoke), never lets it out under the old key.
- `afterRemove(projectId, edgeId)`: records the hold for that edge, and flushes the seat's held posts as soon as its
  check returns. server.js's remove route passes `body.edge_id`. Withdraw is unchanged (no edge, nobody holds a key).
- `ownRemove`: records the hold for that computer, and flushes after its key step.

## Not changed / not covered
- The room's remove line: it is now true.
- No seat at remove time, or a seat replaced while the check is out: nowhere to keep the hold (as #5191's own note).
  Holds live in memory: a board restart while one waits forgets it (held posts are lost on restart anyway).
- The hour-drop note is the existing generic one; it does not say the room could not be checked.
- The window was never observed (four runs of the two-account proof); this closes what the code shows.

## Validation (focused, Splinter 11-30)
- engine/fedseats.test.js: held then sent under the new key only (with a no-remove control); a check that comes back
  without rotating keeps it held until the room moves; a failed check keeps it held; a never-pinned edge or no edge
  holds nothing. engine/fedseats.ownremove-7028.test.js: an own computer's remove holds then sends under the new key; a
  computer let back in before any post holds nothing. server.fedmembers-4649: the route passes the edge.
- Mutants, all caught: no hold; release on "check returned"; no ownRemove hold; pinned test ignored; epoch ignored.
- engine/fedseats*.test.js, server federation tests, engine.reachable, tools.every-test-runs, no-name-refs-3071,
  no-brand-refs-1881: 396/396.
