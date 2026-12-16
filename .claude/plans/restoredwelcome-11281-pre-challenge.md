---
pre_challenge: true
method: challenge-loop
branch: restoredwelcome-11281
diff_hash: e174a1b49a83fd8357273d37e881f89f2bbf18b17caaaf9cf13363c1dc86fbe1
validation: passed
subdir_audit: passed
timestamp: 2026-12-16T19:06:47Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total actionable findings:** 4, all fixed
**Deferred:** 0 | **Asked (awaiting user):** 0

Iteration 2 changed the design: the first version read the restore's mark, which is there before any file is.
The last iteration read the whole branch.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 2 NITs
- [WARNING] a restored copy now arms its own setup guide --> answered: wanted (#10783), in the plan. The old guide's folder blocking it was filed as #11282

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs
- [WARNING] engine/firstrun.js - a restore that stopped part way counted as set up --> FIXED (f861fce610): written by the finish instead
- [WARNING] the plan's line about the Getting started room was wrong, and copies without rooms lost it --> FIXED (f861fce610)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs
- [WARNING] engine/restoreworld.js - a backup with rooms but no settings never asked who the person is --> FIXED (41d4926272)
- [NIT] the order was not pinned by a test; an empty list counted as rooms --> FIXED (41d4926272)
- [NIT] a failed write is not repaired by a rerun --> left: the person sees the welcome once, as before

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 2 NITs
- [NIT] settings written by the new Kosmos between a crash and its rerun would count as restored --> left: needs a crash part way and a person using that copy before the rerun
- [NIT] the record is written even when some posts could not move --> left: as planned
