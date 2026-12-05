---
pre_challenge: true
method: challenge-loop
branch: sessfresh-9486
diff_hash: 210786fb12a6c7c409f7fe750a98c4f06764480c982a5ecd3c6575f5dc495c24
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T13:01:51Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

Card kosmos#9486 slice 14: GET /api/status refills the session list off the board's thread right after its gather,
so the card build's instructions.staleness reads it kept instead of refilling it with a blocking list-sessions.
Six blind rounds; round 6 found no bug.

#### Iteration 1: 2 SHOULD + 1 NIT, fixed in 6e24c143df
- [SHOULD] no margin: a list fresh at the await aged during the build. Now refilled when over 1 s old.
- [SHOULD] stamped when the read began. Now stamped when it returns.
- [NIT] removal records read before the await. The refill now sits right after the gather.

#### Iteration 2: 1 SHOULD + 2 NIT, fixed in 649003e846
- [SHOULD] a test with 100 ms of real-time slack: now 500 ms.
- [NIT] the refill skipped the session test seam: sessionsRefill honours it.
- [NIT] the cache comment overstated: corrected.

#### Iteration 3: 1 SHOULD + 1 NIT, fixed in 41a0477ae3
- [SHOULD] a wedged tmux held every status reply up to 5 s then refilled synchronously anyway: the route waits at most 1 s.
- [NIT] concurrent requests each spawned a read: one shared in-flight read.

#### Iteration 4: 1 SHOULD (test), fixed in 85ebabe7d2
- [SHOULD] the margin test raced the new 1 s bound under load: it passes a wait past the read.

#### Iteration 5: 1 SHOULD (test), fixed in d6de6ba05c
- [SHOULD] the wedged-tmux test waited a fixed 2.6 s: it now awaits the shared read.

#### Iteration 6: no bug

#### Controls run by the author (each turned a test red)
- no refill in the route (1) · sessionsForGather ignoring age (2) · start stamp (1) · route without margin (1)
- margin ignored (1) · seam ignored (1) · unbounded wait (1) · no shared read (1, re-run after round 5)
