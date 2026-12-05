---
pre_challenge: true
method: challenge-loop
branch: sweepwait-9486
diff_hash: 56bc48ad0321827945a55d311fb6d5ef4d18d16c8d7b9277e495096b6c0d72a8
validation: passed (test:pre-pr on 0cdc2dbd0c: 681 tests, 680 pass, 0 fail, rc 0, 2026-12-05 00:02 CST)
subdir_audit: passed
timestamp: 2026-12-05T06:03:39Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes. Round 5 found nothing above NIT; its two NITs (comments) were fixed in 0cdc2dbd0c.
**Scope:** the whole branch, slice 4 of #9486: the runner restart, connection-lost and class-1 sweeps decide on the sweeps' shared reading and read fresh, off the thread, just before they act.
**Fixed:** 13 | **Deferred:** 3 | **Asked:** 0

Final validation: pre-pr on 0cdc2dbd0c (queued turn), 72 test files and the gates, 681 tests, 680 pass, 0 fail, rc 0. The commit after it only adds the plan's review 5 lines. CI runs the full suite on the push.

### Per-Iteration Breakdown

#### Iteration 1
- [WARNING] connlost read the cards per send, never re-checked the gate after the wait, and decided from the shared reading without the agent's current card --> FIXED (73677903da): fresh() seam once a sweep, gate asked again after the wait
- [NIT] runner restart asks allowed() again last --> FIXED (73677903da)
- [NIT] one tick of pre-restart idle memory in the second pass --> DEFERRED: it cannot restart on that tick (max 0)

#### Iteration 2
- [WARNING] passOnce asked heldByMove before the awaited reads; restartAsync does not refuse a held agent --> FIXED (ec9064b848)
- [NIT] the tick asked roster() three times --> FIXED (ec9064b848): both passes take the tick's reading

#### Iteration 3
- [WARNING] an unreadable card counted as a recovery in connlost, so a wedged agent might never reach MIN_SWEEPS --> FIXED (cdb356b8c6)
- [NIT] class-1 fresh() must be synchronous --> FIXED (cdb356b8c6)
- [NIT] comments made false by the change --> FIXED (cdb356b8c6)
- [NIT] logs and the sticky escalated flag come from the shared reading --> DEFERRED: they only log or show

#### Iteration 4
- [WARNING] round 3 also skipped a remembered card, which could starve the retry under load --> FIXED (eb7da405e0): only an unreadable card is skipped; tests pin both directions
- [NIT] makeTick's doc names fresh() --> FIXED (eb7da405e0)
- Accepted, stated: a Codex restart after an upgrade can wait longer on a loaded board (later, never wrong) --> DEFERRED

#### Iteration 5
- [NIT] x2 class-1 comments still said the scrape is always live --> FIXED (0cdc2dbd0c)
**Converged.**

### Outstanding questions (ASKED)
None.
