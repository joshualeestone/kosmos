# ownerhold-9765: an owner's own post waits for the new key after a remove

Addresses kosmos#9765.

## Problem
When an owner removes someone, the owner's room says at once that new messages use a new key the removed person
does not have. The key changes only when `afterRemove`'s check (asked after the remove) comes back and rotates the
room. Until then the owner's `sendPost` sealed under the old key, which the removed member still holds. The other
direction was already covered: a removed member's posts to the owner wait for that check (#5191, holdForCheck).

## Change (engine/fedseats.js)
- `awaitingRemoveCheck(s)`: this screen removed someone and no check asked after it has come back. Unlike
  `checkedBeforeRemove`, a room never checked counts as waiting (that one reads false there, its own safe side).
- `sendPost`: in a sealed owner room with a key, while `awaitingRemoveCheck`, the post is held (`holdPost`), with a
  room line saying why. It goes when the check is in, under the key the check leaves; past the hour it is dropped
  with the existing note. Fail closed: a check that keeps failing never lets it out under the old key.
- `afterRemove`: flushes the seat's held posts as soon as its check returns, not at the next 60 s pass.

## Not changed
- The room's remove line: it is now true.
- Rooms with no remove, member rooms, unsealed rooms: `awaitingRemoveCheck` is false or the branch is not reached.
- The window was never observed (four runs of the two-account proof); this closes what the code shows.

## Validation (focused, Splinter 11-30)
- New tests in engine/fedseats.test.js: held then sent under the new key only (with a no-remove control); a failed
  check keeps it held. Both red without the hold; the first red without the flush.
- engine/fedseats*.test.js, server.fed*/own* federation tests, engine.reachable, tools.every-test-runs,
  no-name-refs-3071, no-brand-refs-1881: 392/392.
