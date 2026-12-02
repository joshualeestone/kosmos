---
pre_challenge: true
method: challenge-loop
branch: resumetell-9649
diff_hash: cdb09c59d0629855f0d3fbf35cc04f46373092f375b566609e9fe7ded7271e6c
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T00:19:28Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, the cap (Splinter's rule). Round 8 found one BLOCKER, fixed with a test and a mutant; past the cap only
a BLOCKER is taken, so round 8's two nits went to follow-up card #9661.
**Converged:** Yes, under the cap rule: rounds 3 to 7 found no blocker; round 8's blocker is fixed and pinned.

Final validation (6j): test:pre-pr on f0b2f8f68a, rebased on origin/main 8a9f76c7b9: 84 test files and the gates, 896 tests, 891 pass,
0 fail. A queued turn that ended 18:19:13 CST. The related suites by hand: 252 of 252.

### Per-Iteration Breakdown (detail and reasons in .claude/plans/resumetell-9649.md)
#### Iteration 1 (opus): 3 blockers. The told line looped (a death on it was a new loss); a told turn that crashed dropped
the original; matching by position named an answered message. Redesigned: keys from wrote(), the told line untracked,
at most two tells.
#### Iteration 2 (opus): 1 blocker. The told turn was credited to a message written while the process started. Fixed:
wroteUntracked() marks the told turn, which credits no message. Stale carried keys cleared.
#### Iteration 3 (opus): no blocker. Carried keys capped at 50 (past 200 the tell count was evicted); told mark cleared on a
result; header kinds and wording.
#### Iteration 4 (opus): no blocker. A told turn that ends well clears the carried keys; tests pin words, caps and the
lost window.
#### Iteration 5 (opus): no blocker. Review 4's clear masked three guards: tests with an errored told turn; the told turn
keeps its own reach. The mutant list corrected and re-run at the head.
#### Iteration 6 (opus): no blocker, no behaviour bug. Two guards given tests (a refused told turn, a later wake-up).
#### Iteration 7 (opus): no blocker. A write during the told line's boot waits behind its turn (was later reported as
not run). Doc comments restored.
#### Iteration 8 (opus): 1 blocker, from iteration 7. A message behind a told line answered with no turn stayed not ready.
Fixed: ready again on that result. Nits to #9661.

### Mutants
33 mutants from every round, re-run together at the head before this proof: every one red (list in the plan file).
