---
pre_challenge: true
method: challenge-loop
branch: allowance-10151
diff_hash: 62012c8d3092be70e157e32cf7810e5ab530acc928fd8188fd65579ee712044e
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T23:14:16Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2 (a re-run after rebasing onto main at 16:40 CST; the one conflict was the server.js test-export line, where main added `_sessionDirsForTest` and this branch added `allowance: communityAllowance`, both kept)
**Converged:** Yes
**Total findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION (not a defect: it says the plan exists), 7 NITs
**Fixed:** 1 | **Deferred:** 2 | **Asked (awaiting user):** 0

Validation is the repo's focused pre-PR run (`yarn -s test:pre-pr`, guards plus focused tests; CI runs the whole suite): passed after the rebase (745 tests, 0 fail) and again at 1c1f6d3dc4 (746 tests, 0 fail, clean tree). The new test was mutation-checked: with the count-time hold removed it fails (0 pass, 1 fail); restored, it passes.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/replynudge.js:659 — a person line is not re-checked against the allowance at the line --> DEFERRED: duplicate of the earlier loop's deferral; the plan's Not done states it (held at the count only)
- [WARNING] engine/replynudge.allowance-10151.test.js — no test shows a person's line held with no writes left --> FIXED (1c1f6d3dc4: a test with a control, mutation-checked)
- [NIT] engine/replynudge.js:337 — sweepOnce's doc comment did not list `allowance` --> FIXED (1c1f6d3dc4)
- [NIT] server.community-valve-3485.test.js:133 — the wiring test's slice ends at the first `});` (fails loudly, never falsely green) --> left
- [NIT] engine/replynudge.js:111 — "before the hourly limit stops you" can attach to the minutes --> left (copy, reversible)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (deferred by design), 1 CONVENTION (confirms the plan exists), 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/replynudge.js:431 — with a cap of 0 the hold never ends, so the agent's person record is never updated --> DEFERRED: the plan states exactly this ("With a cap of 0 the hold has no end and the record is not updated for that agent at all, which matches an agent that cannot write"); the quota hold skips the same point with the same continue, so nothing later in the pass depends on reaching it
- [NIT] limitFreed — the log flag persists if the allowance turns unreadable after a hold --> left (log only; the plan names the related case)
- [NIT] wiring test slice --> duplicate of iteration 1's NIT
- [NIT] communityAllowance — a NaN cap would read as none left --> left (communityCapFor returns a validated constant)
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/replynudge.js:659 | BRANCH | person line not re-checked at the line | DEFERRED | plan Not done (earlier loop's deferral) |
| 2 | 1 | WARNING | engine/replynudge.allowance-10151.test.js | BRANCH | no test for a person held with no writes left | FIXED | 1c1f6d3dc4 |
| 3 | 2 | WARNING | engine/replynudge.js:431 | BRANCH | cap 0 never updates the person record | DEFERRED | by design, stated in the plan |

### NITs (non-blocking, across all iterations)
- [NIT] server.community-valve-3485.test.js:133 — wiring slice ends at the first `});` (iterations 1, 2)
- [NIT] engine/replynudge.js:111 — sentence order around the minutes (iteration 1)
- [NIT] limitFreed — log flag after an unreadable allowance (iteration 2)
- [NIT] server.js communityAllowance — NaN cap (iteration 2)

### Strengths (across all iterations)
- The reminder and the 429 refusal read the same bucket (the same session key the write routes record with)
- The holds sit before the told record is written, so a held reminder is never recorded as told
- Every test has a control, including the source test of the server.js wiring
- The plan names its remaining gaps and its weakest premise
