---
pre_challenge: true
method: challenge-loop
branch: connectflake-10410
diff_hash: 3d4f8fd808ac0cff0a8973cd73e9776ce660d6915dd553fb9396289ed2489032
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T00:47:23Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes (iteration 8 returned NITs only)
**Total findings:** 17 actionable (1 BLOCKER, 14 WARNINGs, 2 CONVENTIONs) plus NITs
**Fixed:** 17 | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation: tools/pre-pr.sh passed at 48d3e223 (65 test files and the guards). engine/connect.test.js whole file:
116 pass and the existing Linux-only skip. Measured: the reset removed from connect.js, both re-arm tests red.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] engine/connect.test.js: a stall in the first wait made submitCode refuse and the hard assert read red before the timing check --> FIXED (76287ab4, attempt helper)
- [WARNING] engine/connect.test.js: tRead taken after the state read --> FIXED (76287ab4)
- [CONVENTION] plan: did not say which stalls still read red --> FIXED (76287ab4)

#### Iteration 2
**Reviewer model:** sonnet
**Self-generated:** 2
- [WARNING] engine/connect.test.js: the re-throw after until()'s deadline could never fire, so a never-arriving start() skipped --> FIXED (dc4db838)
- [WARNING] engine/connect.test.js: the retry test read a field a stalled first attempt never set --> FIXED (dc4db838)

#### Iteration 3
**Reviewer model:** opus
**Self-generated:** 1
- [WARNING] engine/connect.test.js: the stall check accepted any STUCK, so a flow broken before the prompt skipped --> FIXED (cf0c8d8c)
- [CONVENTION] engine/connect.test.js: driverTest setup duplicated in the retry helper --> FIXED (cf0c8d8c, driverSetup)

#### Iteration 4
**Reviewer model:** sonnet
**Self-generated:** 1
- [WARNING] engine/connect.test.js: an expiry sooner than the window was accepted as a stall --> FIXED (b54f9810)
- [WARNING] engine/connect.test.js: a stall over the original window's end could hide a missing reset --> FIXED (b54f9810, late-tick guard)

#### Iteration 5
**Reviewer model:** opus
**Self-generated:** 1
- [WARNING] engine/connect.test.js: the "expiry too soon" check ran after a 3 s wait and could never fire --> FIXED (70ac42f7, runner wrapper times the flow)
- [WARNING] engine/connect.test.js: inOriginal measured from tStart skipped slow starts --> FIXED (70ac42f7)

#### Iteration 6
**Reviewer model:** sonnet
**Self-generated:** 1
- [WARNING] engine/connect.test.js: the retry test's CONTROL could flip on a stall --> FIXED (09d0bb91)
- [WARNING] engine/connect.test.js: the browser-arm expiry was accepted as a stall --> FIXED (09d0bb91)

#### Iteration 7
**Reviewer model:** opus
**Self-generated:** 1
- [BLOCKER] engine/connect.test.js: killedAt timed the launch kill start() sends before the paste screen, so the stall check could never pass --> FIXED (80bcf263)
- [WARNING] plan: claimed a missed kill was the only gap --> FIXED (80bcf263)
- [WARNING] engine/connect.test.js: the CONTROL could not fail on its own --> FIXED (80bcf263, removed; judgedOn >= 2 named as the proof)
- [WARNING] engine/connect.test.js: three slow starts skipped instead of failing --> FIXED (80bcf263, now throws)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
**Converged** - no new actionable findings. (One NIT, a garbled plan sentence, fixed in 48d3e223.)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/connect.test.js | BRANCH | stall made the hard assert red first | FIXED | 76287ab4 |
| 2 | 2 | WARNING | engine/connect.test.js | SELF | dead re-throw after deadline | FIXED | dc4db838 |
| 3 | 3 | WARNING | engine/connect.test.js | SELF | any STUCK accepted as a stall | FIXED | cf0c8d8c |
| 4 | 4 | WARNING | engine/connect.test.js | SELF | expiry too soon accepted | FIXED | b54f9810 |
| 5 | 5 | WARNING | engine/connect.test.js | SELF | too-soon check could never fire | FIXED | 70ac42f7 |
| 6 | 6 | WARNING | engine/connect.test.js | SELF | CONTROL could flip on a stall | FIXED | 09d0bb91 |
| 7 | 7 | BLOCKER | engine/connect.test.js | SELF | launch kill timed as the expiry kill | FIXED | 80bcf263 |
| 8 | 7 | WARNING | engine/connect.test.js | SELF | three slow starts skipped | FIXED | 80bcf263 |

### NITs (non-blocking, across all iterations)
- [NIT] engine/connect.test.js: the judged branch's submitted.ok message blames only the window (iteration 8)
- [NIT] engine/connect.test.js: a full skip returns green on CI; named as the plan's weakest premise (iteration 8)
- [NIT] .claude/plans/connectflake-10410.md: garbled sentence (iteration 8, fixed)

### Strengths (across all iterations)
- Every bound is measured from an instant on the safe side of what it bounds (first paste read, tSubmit)
- A broken reset reads red on any judged attempt; measured with the reset removed from connect.js
- The retry test can fail both ways; the start-stall check rejects a broken clock and other STUCK reasons
