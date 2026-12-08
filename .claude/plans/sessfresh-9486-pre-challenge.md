---
pre_challenge: true
method: challenge-loop
branch: sessfresh-9486
diff_hash: 5f4866ccbfdbd35dfac01242cfc1014abaffe1161e85a85cff7407d44eeea1a9
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T13:04:00Z
iterations: 9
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

## Rebase onto main a1b2ab432f, 12-08 (07:04 CST), re-reviewed 3 blind rounds
- Conflicts: engine/status.js's module.exports line (main's line plus this branch's three entries), and server.js's buildStatusBody, where main's slice 16 (an awaited launchd probe, up to LAUNCH_PROBES_WAIT_MS) went in at the same spot as this branch's refill.
- Round 7 (Sonnet): WARNING, the refill sat before the probe wait, which could age the refilled list past its margin before the cards read it. Fixed: the refill now comes after the probe; the pin requires it (mutant: refill first, red).
- Round 8 (Opus): WARNING, the pin's between-check rejected only const/let/if/for/try lines, so a bare await or assignment passed. Fixed: any code line between the gather and the refill fails (mutants: a bare await, an assignment, red; control: a comment-only line, green). WARNING, the margin comment overstated; reworded. MINOR (kept, design reviewed 12-05): a slow off-thread read stamped on return can replace a newer synchronous read; the refill does not take buildStatusBody's `after`.
- Round 9 (Sonnet): no BLOCKER, no WARNING. MINORs kept as follow-ups: the probe-line strip is not anchored to its catch tail; a `/*` inside a `//` comment in that span could hide code from the pin.
- Validation: tools/pre-pr.sh PASSED on b152f2b28c (1217 pass, 0 fail, 139 test files).
