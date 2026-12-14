---
pre_challenge: true
method: challenge-loop
branch: missedrow-11034
diff_hash: 38a0058f68ceb428cc1a2dd27699ad36ba5479a1774632248c0396b6978453a1
validation: passed
subdir_audit: passed
timestamp: 2026-12-14T08:12:10Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

Re-review after a hand-resolved rebase onto kosmos main e234e44139. The first loop (6 iterations, converged
2026-12-14T03:21Z, proof at the branch's previous head b81bc9fb65) covered the card's change. This loop
covers the whole branch again after the conflict with kosmos#10161 ("Leave it" on the iPhone's Tasks tab) in
ios/Kosmos/TasksLogic.swift was resolved by hand: Tasks.offersLeaveMissed now reads
repeatMissedDown || repeatMissedRow, as the page's leaveBtn does. Logic tests were extended (offer checks, the
button/sentence agreement loop, a pin on the page's rule). A mutant that drops the new reason fails 3 checks.

**Iterations:** 3
**Converged:** Yes
**Total findings:** 6 non-nit (0 BLOCKERs, 6 WARNINGs, 0 CONVENTIONs), 11 NITs
**Fixed:** 4 | **Deferred:** 2 (plus duplicates of deferred items in iteration 3) | **Asked (awaiting user):** 0

Validation: validation_log_run_or_skip (yarn test:pre-pr) passed at each iteration, last for hash 38a0058f68ce.
Also run by hand on the rebased branch: all 18 iPhone logic runners pass (tasks 276/276); yarn test:pre-pr 5213 pass of
5219, 0 fail; the named missed-run test files 79/79.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/missedtell.js:190 and web/index.html leaveBtn comment: "a later miss brings it back" reads as one miss for this card's reason, which needs two in a row --> FIXED (efd53a6)
- [WARNING] .claude/plans/missedrow-11034.md: the hourly lag was understated (about three hours, not two) --> FIXED (efd53a6)
- [WARNING] server.js:28056: the route, the icon count and the push read the down list separately --> DEFERRED: all go through unreviewedMissed, so they differ only if a down time is recorded between two reads in the same poll
- [NIT] engine/taskrepeat.js missedSlots duplicates the slot walk in missedRuns
- [NIT] engine/missedtell.js:158 long doc comment

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] release/whats-new-pool.json: the plan's promised What's New line had no durable home --> FIXED (the duty and its words are on kosmos#11034, kept open until served; plan points there; 20fc0ad)
- [NIT] server.js:28060 comment overstated the rule --> fixed (20fc0ad)
- [NIT] comment width in engine/missedtell.js
- [NIT] the two rules test down overlap differently (deliberate, review 3 of the first loop)
- [NIT] an extra slot walk per read
- [NIT] the seed mark rename records same-minute stalls of the old rules too

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 2 (the seed rename at update time, deliberately accepted in iteration 2 and in the plan; the hourly lag, the plan's stated weakest premise, corrected in iteration 1)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/missedtell.js:190 | BRANCH | one later miss sounded enough | FIXED | efd53a6 |
| 2 | 1 | WARNING | .claude/plans/missedrow-11034.md:47 | BRANCH | hourly lag understated | FIXED | efd53a6 |
| 3 | 1 | WARNING | server.js:28056 | BRANCH | separate down-list reads | DEFERRED | same predicate, one poll at most |
| 4 | 2 | WARNING | release/whats-new-pool.json | BRANCH | What's New promise not durable | FIXED | card #11034, 20fc0ad |
| 5 | 2 | NIT | server.js:28060 | BRANCH | comment overstated rule | FIXED | 20fc0ad |
| 6 | 3 | WARNING | server.js:35869 | BRANCH | seed rename at update time | DEFERRED | accepted in iteration 2 and the plan |

### NITs (non-blocking, across all iterations)
- missedSlots duplicates the slot walk in missedRuns (iterations 1, 3)
- long or wide comment lines in engine/missedtell.js (iterations 1, 2, 3)
- the two rules' different down-overlap tests are deliberate (iteration 2)
- an extra slot walk per read (iteration 2)

### Strengths (across all iterations)
- Every reader (route, icon count, project pill, push, Leave it) goes through unreviewedMissed, so they cannot disagree (all iterations)
- The page and the iPhone are pinned to each other: the reason sentence and the leaveBtn rule are checked against web/index.html by the Swift logic tests (iterations 2, 3)
- Tests carry controls: one miss as a control, boundary cadences, down-time cases, clock-change room (iteration 2)
