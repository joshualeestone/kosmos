---
pre_challenge: true
method: challenge-loop
branch: maskrun-12112
diff_hash: c96527cbbadfa09eb07cb53117efa5212c9a3eec0bf1702b53d4cc164ad643b5
validation: passed
subdir_audit: passed
timestamp: 2027-01-01T11:15:19Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3 (6.0 initial validation pass counted as iteration 1, then two blind review rounds)
**Converged:** Yes
**Total findings:** 2 (1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 8 NITs)
**Fixed:** 1 | **Deferred:** 1 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1 (6.0 initial validation)
**Reviewer model:** none (validation helper)
**New findings:** 1 BLOCKER, 0 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** 0 of the above (6.0's synthetic finding is BRANCH by instruction)
- [BLOCKER] initial-validation: engine.reachable.test.js "no engine export is tested, excused by nobody, and reachable from nowhere" failed on engine/secretmask.js _testRegexes --> FIXED (commit 610ce1e204: seam excused by file, as computerprint's _test* are)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (ITER_COMMITS empty when the reviewer ran)
- [WARNING] engine/secretmask.js:1492 - the cap also refuses a binary whose printable runs add up to more than 8 MiB, which main stored --> DEFERRED: accepted cost, measured and recorded in the plan (main stored 9 MiB of runs; main ran out of memory from about 16 MiB held; 1 of 556 real binaries of 8 to 64 MB on this Mac in that band). The batching fix is backupscan.js (Angel's file, agreed follow-up m20017). Pinned by a new test (9 MiB refused, 7 MiB control stored; a 64 MiB-cap mutant reddens it) in commit 610ce1e204.
- [NIT] engine/secretmask-bounded-12112.test.js:37 - held control at the cap ran two 8 MiB searches --> applied in 610ce1e204 (one search)
- [NIT] engine/secretmask-bounded-12112.test.js:64 - old-form controls assert V8 behaviour
- [NIT] engine/secretmask.js:1460 - mask() hashes an over-cap text for the cache key before maskFresh refuses it

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 0 actionable (two NITs repeat iteration 2's NITs)
**Converged** - no new actionable findings. This round reviewed the whole branch diff against origin/main.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine.reachable.test.js:767 | BRANCH | _testRegexes tested, exported, reachable from nowhere | FIXED | 610ce1e204 |
| 2 | 2 | WARNING | engine/secretmask.js:1492 | BRANCH | binaries with more than 8 MiB of runs now refused, main stored them | DEFERRED | accepted cost, measured in plan, pinned by test, follow-up in backupscan.js with Angel |

### NITs (non-blocking, across all iterations)
- [NIT] engine/secretmask-bounded-12112.test.js:37 - held control ran two full searches at the cap (iteration 2; applied)
- [NIT] engine/secretmask-bounded-12112.test.js:64 - the old-form throw controls test V8, not Kosmos (iterations 2 and 3)
- [NIT] engine/secretmask.js:1460 - over-cap text is still hashed for the cache key before refusal (iterations 2 and 3)
- [NIT] engine/secretmask-bounded-12112.test.js:20 - the title says "nothing searched" but the timing bound does not prove it; the UNCHECKED assertion does (iteration 3)
- [NIT] engine/secretmask-bounded-12112.test.js - no committed whole-mask test on one long key-character run just under the cap (plan measurement covers it; about 1.2 GB peak) (iteration 3)
- [NIT] engine/secretmask-bounded-12112.test.js:44 - the held control at the cap is the heavy part of the file on a shared runner (iteration 3)

### Strengths (across all iterations)
- The regex rewrites are the {N,} expansion itself, with the same greedy order; short-text equivalence tests compare every match (iterations 2 and 3)
- The refusal reuses UNCHECKED and split_search_limit, so every caller traced fails closed (iterations 2 and 3)
- Each test has a control that can come out the other way; the plan names its weakest premise and measured costs (iterations 2 and 3)
