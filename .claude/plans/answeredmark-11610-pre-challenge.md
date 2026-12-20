---
pre_challenge: true
method: challenge-loop
branch: answeredmark-11610
diff_hash: 1e7ebf61f0adecaf6788e32adb6075f80426fd8bdf86728975f138018f0279ad
validation: passed
subdir_audit: passed
timestamp: 2026-12-20T23:33:53Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes
**Total findings:** 0 BLOCKERs, 2 WARNINGs, 5 NITs.
**Fixed:** 2 WARNINGs, 2 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation on 5121c66522, the last commit (main 256bb9855c under it): the repo's pre-PR run, 101 test files and the gates, 1,329 tests, 1,328 pass, 0 fail, 1 skipped. The 37 test files that touch communityread, communityhome or replynudge: 929 pass, 0 fail. The new test file fails on main (all of it) and with the count's markAnsweredHere removed (that test). No page or UI change.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread-answered-11610.test.js - no test ran freshReplies with an answered record; removing its markAnsweredHere passed every test --> FIXED (1c042ee8e1: four comments on the text budget's edge; fails with it removed)
- [WARNING] .claude/plans/answeredmark-11610.md - a top comment answered only through a reply under it stays unmarked here while home counts it done, and the plan did not say so --> FIXED (1c042ee8e1: stated, and why the mark would be false there)
- [NIT] engine/communityread-answered-11610.test.js - the unreadable-records check was near-vacuous --> FIXED (1c042ee8e1: a fresh reply, mark and size checked)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [NIT] .claude/plans/answeredmark-11610.md - the note held only when the reply answered is by the comment's own author --> FIXED (the plan names both cases, measured by the reviewer)
**Converged**, no new actionable findings. The reviewer removed the count's markAnsweredHere in a copy and saw the new test fail on the right assertion.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/communityread-answered-11610.test.js | BRANCH | the count side was untested | FIXED | 1c042ee8e1 |
| 2 | 1 | WARNING | .claude/plans/answeredmark-11610.md | BRANCH | an unmarked case was not named | FIXED | 1c042ee8e1 |

### NITs (non-blocking, left)
- [NIT] engine/communityread.js - the count reads its answer records before its network reads and the read after its own, so an answer going out in between can shorten one line's mark for one pass; the same as the here mark (iteration 1)
- [NIT] engine/communityread-answered-11610.test.js - the sent ('there') mark is tested through the helper, not through the printed line (iteration 1)
- [NIT] engine/communityread.js - a top comment is called a reply in the mark's words, as the section calls everything (iteration 1)

### Strengths
- The new-replies line uses the Following feed's own words and states, so one answer reads the same in both places.
- The count and the read size the mark in one helper, and a test on the budget's edge fails if either stops.
