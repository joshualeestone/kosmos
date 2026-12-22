# handoverleft-11632: what slice 5b of #8710 left open

Card: kosmos#11632. Stacked on handoverapprove-8710 (kosmos PR #11633) until that merges; then rebased onto main.
The full design is in `.claude/plans/handoverapprove-8710.md` (round 6 and the Rejected section were folded in there
on this branch). This file names only what this branch changes.

## Pieces

1. `engine/handoverapprove.js` `pending()`: an answer with no `handovers` array, or a non-empty list none of whose rows
   can be read, is "Kosmos+ could not be asked", never "nothing waits". A row for another company counts as unreadable.
   An exact repeat of a row is shown once; two readable rows for one id that differ are a contradiction, read as
   "could not be asked" (review round 4); differing includes the emails and time the screen shows (review round 6), wherever the second one sits in the list, past the 50 shown included
   (review round 5).
2. `server.js`: one approval at a time is a boolean rather than a Set (only one can run anyway). This branch's first
   version used an id slot, which let an empty id through (review round 2); the Set on handoverapprove-8710 did not.
3. `approve()` passes `appDir` to handoversign only when the caller gave one, so an `appDir` in the signing options is
   never overwritten with undefined (review round 1 of this branch).

## Rejected

- Logging how many rows were unreadable: the engine's hand-over modules log nothing and leave the words to the screen;
  a list where every row is unreadable already says "could not be asked".
- A new test that the real tunnel carries `refusal.status` on a 404: `engine/remote-refusal-5744.test.js` already pins
  that `remote.macRequest` returns the tunnel's refusal line as `refusal: { status, code, currentEpoch }`.
