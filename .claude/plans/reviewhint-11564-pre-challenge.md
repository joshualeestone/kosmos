---
pre_challenge: true
method: challenge-loop
branch: reviewhint-11564
diff_hash: 478dc6825dbd2326be154e5afb7a18c64a2d7c6482dd3516bc6764e0de0e96ed
validation: passed (targeted, not the full suite: server.task-final-word-6066, engine/tasklist-tells-9515, cli.task-show-8202, 28/28; full kosmos suites run only through the queue and in CI)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-19T23:48:04Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 19 (0 BLOCKERs, 8 WARNINGs, 0 CONVENTIONs, 11 NITs)
**Fixed:** 4 | **Deferred:** 2 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js:8865 - the count anchored on the last "built" row, but a wait switched to a review is a wait-only change that writes no row (tasks.js setBuilt, waitsOnly), so a reviewer who wrote earlier never heard the line --> FIXED (2436c75bc0): replaced by a keyed in-memory record, with a test that switches the wait after a message
- [WARNING] server.js:8889 - the hint was computed after the deliveries were awaited, so two quick messages could both count 2 and miss the line --> FIXED (2436c75bc0): the key is checked and recorded synchronously when the line is said
- [NIT] server.js:8865 - a conversation read on every message --> gone with the row count (2436c75bc0)
- [NIT] test - no case for a new mark saying it again --> taken in iteration 3
- [NIT] server.js:8865 - `by` truncated to 80 characters --> gone with the row count

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js:8867 - a review wait cleared and set again on the same mark (a wait-only correction keeps builtAt) is the same key, so the line is not said again --> DEFERRED: the agent already heard it on this very mark; a new mark says it again (in the plan)
- [WARNING] server.js:8870 - the key is spent when the line is built, even if the answer is never read --> DEFERRED: a failed send throws before the answer; the rest is the plan's weakest premise
- [NIT] comment wrap --> taken (6746cfe12a)
- [NIT] Map whose values were never read --> Set (6746cfe12a)
- [NIT] test comment "not counted" misleading --> corrected (6746cfe12a)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above (both cite lines iteration 1 wrote)
- [WARNING] server.task-final-word-6066.test.js:180 - no test for "a new mark says it again"; dropping the mark time from the key left every test green --> FIXED (56073ec6e5): new test, red when the mark time leaves the key
- [WARNING] server.js:8859 - the wait term in the key was always 'review', and the comment credited the key for a switched wait --> FIXED (56073ec6e5): term removed; the claim deleted from the comment, which now states that nothing is recorded before a review is waited on
- [NIT] server.js:33915 - the key is spent whatever the delivery did --> a clause in the comment (56073ec6e5)
- [NIT] server.js:8868 - lowercase versus sameAgentName --> left: the sender is always the roster card's canonical name; a mismatch only says the line again

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs (2 raised, both the iteration 2 deferrals), 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (deferred):** 2
- [NIT] plan's mutation count stale --> re-measured, 3 red (88e0c6457f)
- [NIT] key joined with NUL --> left: neither part can hold one
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | server.js:8865 | BRANCH | count missed a wait switched to a review | FIXED | 2436c75bc0 |
| 2 | 1 | WARNING | server.js:8889 | BRANCH | count raced two quick messages | FIXED | 2436c75bc0 |
| 3 | 2 | WARNING | server.js:8867 | SELF | same mark, review wait reset | DEFERRED | heard on this mark already |
| 4 | 2 | WARNING | server.js:8870 | SELF | key spent before the answer is read | DEFERRED | weakest premise in plan |
| 5 | 3 | WARNING | server.task-final-word-6066.test.js:180 | SELF | new-mark rule untested | FIXED | 56073ec6e5 |
| 6 | 3 | WARNING | server.js:8859 | SELF | dead wait term and its comment claim | FIXED | 56073ec6e5 |

### NITs (non-blocking, across all iterations)
- [NIT] server.js:8868 - lowercase key versus sameAgentName (iterations 3, 4)
- [NIT] server.js:8869 - NUL separator (iteration 4)
- [NIT] FIFO eviction never refreshed on use (iteration 2)

### Strengths (across all iterations)
- taskReviewHint stays a pure test of the task; the once-rule wraps it at the route, and the final-word hint still wins without spending a key (iterations 3, 4)
- The check and record happen in one synchronous step, so no race (iterations 2-4)
- Every failure (restart, eviction) only says the line again (iterations 2-4)
- Tests carry controls and each mutation turns them red (iterations 3, 4)
