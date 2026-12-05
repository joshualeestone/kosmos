# heldfirst-9486 (kosmos#9486 slice 8), stacked on lazynudge-9486 (slice 7, PR #10046)

## Measured first
The unanswered-nudge minute timer took two whole-board snapshots; slice 7 made the first lazy. The second fed
roomhold.flushReleased, which tells nothing unless some member holds a post. At 05:12 CST 12-05 this Mac held none:
the roomhold directory had 8 `.told.json` records and no held file with an id.

## In this branch
- engine/roomhold.js anyHeld(): lists the roomhold directory and is true if any `<safeKey>.json` held file holds an id
  (read through heldProjects, as flushReleased reads it). safeKey strips dots, so .told.json / .digest.json / .cap /
  .paused / .limit never count. An unlistable directory other than a missing one answers true (the sweep reads as before).
- server.js: inside the existing try, `if (!roomhold.anyHeld()) throw null;` before the snapshot; the catch only skips,
  and the timer's later blocks each have their own try.

## Weakest premise
Every path in flushReleased starts from heldIn, checked by reading it and by two reviewers. What is skipped while nothing
is held is tidying (stale .cap / .paused notes, the in-memory input notes); those name posts that are gone.

## Review (2 rounds): anyHeld moved above flushReleased's doc, the check inside the try, the deferred tidying said; round 2 no findings.

## Tests
engine/roomhold-anyheld-9486 (2, new; the suite's engine/*.test.js glob runs it), server.agyhold-4588 (26), and
roomhold-agyhold-4588, roomhold-paused-9735, limithold-5805, chat.unsent-6256, roomhold-stale-4926, roomhold-n7diag-4926.
