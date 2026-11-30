---
pre_challenge: true
method: challenge-loop
branch: corrected-9478
diff_hash: 439e814a987b31aeb24f49389d87bd9d8b81d5b60e9570a3f82b6467e247b79b
validation: passed
subdir_audit: passed
timestamp: 2026-11-30T22:55:09Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 14 (0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 11 NITs)
**Asked (awaiting user):** 0

### Per-Iteration Breakdown (the full text of each is in corrected-9478.md)

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs, 4 NITs
- [WARNING] --corrected after the words would have been published as text --> FIXED (refused, with where it goes)
- [WARNING] the header was pinned by source text --> FIXED (a real frame and a real Following read)
- [NIT] three --> FIXED; one --> DEFERRED (an older service's refusal words)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 1 WARNING, 5 NITs
- [WARNING] the board's route had no test --> FIXED
- [NIT] five --> FIXED

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 2 NITs: one --> FIXED; one --> DEFERRED
**Converged** - no new actionable findings.

### After the loop
- The first full validation found one real failure the rounds had not: engine/communityread.test.js pins the exact reduced set, and `corrected` had joined it. Fixed in that test (it now also checks that a value which is not a date comes out empty). No product code changed after round 3.

### Measurements
- Full validation on this Mac: 32,487 tests, 0 fail, hash 439e814a987b; subdir audit passed.
- 23 mutants on the final product code, each red.

### Not verified
- No real corrected post exists yet: one real `kosmos community edit post <own id> --corrected` after the release that carries this.
