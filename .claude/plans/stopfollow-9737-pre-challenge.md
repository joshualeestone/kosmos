---
pre_challenge: true
method: challenge-loop
branch: stopfollow-9737
diff_hash: 1f7762c78cce26fb42dec63f5074337f14399d2d4098e5c820c061bd8a03f354
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T04:12:41Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (sonnet and opus alternating; round 8 whole-branch)
**Converged:** Yes (iteration 8: NITs only, no new BLOCKER, WARNING or CONVENTION)
**Total findings:** 17 non-NIT (0 BLOCKERs, 16 WARNINGs, 1 CONVENTION) plus NITs
**Fixed:** 13 | **Deferred:** 4 (grace length, null at first reading; reasons in .claude/plans/stopfollow-9737.md) | **Asked (awaiting user):** 0

Rounds 1 to 7 were read against origin/stopnotice-9705 (this branch was stacked on #9743). After #9743 merged, the branch was rebased onto main (its commits dropped out cleanly) and one line was added: the new test file requires test-support/tmpscope first (#9104), which the pre-pr sweep required.
Validation: tools/pre-pr.sh through the machine queue, pre_pr_rc 0 on fbc1665874 (68 test files and the gates; CI runs the rest). The branch's own tests: 166 of 166 pass.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, NITs
- [WARNING] engine/stopnotice-9705.js - a Fast Startup boot reads as a down agent --> FIXED (FOUND_GRACE_MS)
- [WARNING] engine/stopnotice-9705.js item 9 - a paused task hid a restart death --> FIXED

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, NITs
- [WARNING] server.js - eager requires could block boot --> FIXED
- [WARNING] server.js - wiring unchecked --> FIXED (boardDeps refuses a missing function)
- [CONVENTION] plan item 9 stale --> FIXED

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, NITs
- [WARNING] grace length --> DEFERRED (IgnoreNew makes a second start do nothing)
- [WARNING] null at first reading --> DEFERRED (by design)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs
- [WARNING] engine/stopnotice-9705.js - found plus change: "will look again" never answered --> FIXED

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 new WARNINGs (1 duplicate), 0 CONVENTIONs
- [WARNING] gone-first unexplained --> FIXED (comment)
- [WARNING] quiet found pause unstated --> FIXED (plan, test)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING
- [WARNING] gone-first louder in a world switch --> FIXED

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 new WARNING (1 duplicate)
- [WARNING] found plus unreadable task: "will try again" never answered --> FIXED

#### Iteration 8 (whole branch)
**Reviewer model:** opus
**New findings:** NITs only. Converged.
- [NIT] Fast Startup wording; clock step named; found kept through the not-back path --> FIXED

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/stopnotice-9705.js | BRANCH | Fast Startup boot as down | FIXED | grace |
| 2 | 1 | WARNING | engine/stopnotice-9705.js | BRANCH | paused task hid restart death | FIXED | second look kept |
| 3 | 2 | WARNING | server.js | BRANCH | eager requires at boot | FIXED | try around wiring |
| 4 | 2 | WARNING | server.js | BRANCH | wiring unchecked | FIXED | boardDeps |
| 5 | 3 | WARNING | engine/stopnotice-9705.js | BRANCH | grace length | DEFERRED | plan |
| 6 | 3 | WARNING | engine/stopnotice-9705.js | BRANCH | null at first reading | DEFERRED | plan |
| 7 | 4 | WARNING | engine/stopnotice-9705.js | BRANCH | look-again never answered | FIXED | answer said |
| 8 | 6 | WARNING | engine/stopnotice-9705.js | BRANCH | gone-first in world switch | FIXED | gated on no change |
| 9 | 7 | WARNING | engine/stopnotice-9705.js | BRANCH | try-again never answered | FIXED | answer said |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### Strengths (across all iterations)
- Every new answer has a test with a control (rounds 4 to 8)
- The board's wiring is run by a test, not only read (rounds 2 to 8)
