---
pre_challenge: true
method: challenge-loop
branch: qhtiming-11434
diff_hash: a5aa8ebfc129a33be87a3aa1da255b81ca3c110729b0ac096e370d6c979b1aac
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T22:30:05Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes
**Total findings:** 14 (0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 6 NITs, plus strengths)
**Fixed:** 4 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop fix commit existed yet)
- [WARNING] server.quiethours-11233.test.js:442 - the Mac-in-use test's 1500 ms Mac hold is a real timer the server starts while answering the reply; it can end before begin() and then fail as "it buzzed during quiet hours", a product-shaped message --> FIXED (2aac08ff6c): hold 3000 ms, fixture assertion ids() is [] before begin(), until() up to 8000 ms
- [WARNING] server.quiethours-11233.test.js:460 - in the last test ada's Nearly Mac hold can end before begin(); the answer is then dropped by replyPassed outside quiet hours and the test passes without running the quietHold branch its name describes (vacuous pass) --> FIXED (2aac08ff6c): HOLD 2800 (under LATE_WINDOW + 150), nearlyAt taken before the request, fixture assertion Date.now() - nearlyAt < HOLD before begin(), and kai not sent before begin()
- [WARNING] server.quiethours-11233.test.js:415 - tests 2 and 3 never check, before begin(), that the gathered push is still unsent; the 3 s gathering window can fire first and fail later with a product-shaped message --> FIXED (2aac08ff6c): ids().length is 1 fixture assertion before each begin()
- [WARNING] .claude/plans/qhtiming-11434.md:29 - the weakest premise named the wrong condition and accepted a mislabelled failure --> FIXED (2aac08ff6c): the plan now names both remaining real timers and how a lost race reads
- [NIT] server.quiethours-11233.test.js:364 - "stands ten minutes before" reads as a frozen clock --> taken: "runs from ten minutes before"
- [NIT] server.quiethours-11233.test.js:375 - let shift shadows the file-level shift --> taken: renamed offset
- [NIT] server.quiethours-11233.test.js:448 - after begin() the Mac is no longer fresh in the module's eyes; what the test checks is unchanged

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] server.quiethours-11233.test.js:392 - a send in flight when the fixture check runs would still surface later as a product assertion (wrong attribution only, not a vacuous pass); reviewer judged it acceptable
- [NIT] server.quiethours-11233.test.js:428 - test 3 has no quietHeldForTests() === 0 check before begin(); covered by ids().length and the later held count
- [NIT] server.quiethours-11233.test.js:381 - a test that throws before begin() leaves the shifted clock; same as the old helper (afterEach resets it)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | server.quiethours-11233.test.js:442 | BRANCH | Mac hold can end before begin(), product-shaped failure | FIXED | 2aac08ff6c |
| 2 | 1 | WARNING | server.quiethours-11233.test.js:460 | BRANCH | Nearly hold can end before begin(), vacuous pass | FIXED | 2aac08ff6c |
| 3 | 1 | WARNING | server.quiethours-11233.test.js:415 | BRANCH | no unsent check before begin() in tests 2 and 3 | FIXED | 2aac08ff6c |
| 4 | 1 | WARNING | .claude/plans/qhtiming-11434.md:29 | BRANCH | weakest premise named the wrong condition | FIXED | 2aac08ff6c |

### Evidence beyond review

- A 1.1 s stall after setup fails the two named tests on main's file with the card's two fixture messages, and passes them on this branch.
- Perturbation (in a scratch copy of 2aac08ff6c): shortening each timer so it runs out before begin() turns the three new fixture checks red, each with its own message ("the gathered answer went before quiet hours began", "the Mac hold ended before quiet hours began", "ada's older answer stopped waiting for the Mac before quiet hours began").
- The file passes 24 of 24; full validation PASSED (hash a5aa8ebfc129), subdir audit 0.

### NITs (non-blocking, across all iterations)
- iteration 1: Mac freshness after begin() (no change); two wording/naming NITs taken in 2aac08ff6c
- iteration 2: in-flight send attribution, test 3 held-count check, clock leak on an early throw (pre-existing)

### Strengths (across all iterations)
- begin() needs no recheck: phonenotify has no start timer and reads clock() at every decision (iteration 1)
- each fixture check sits in the same synchronous run as begin(), so a passing check means the race was won (iteration 2)
- until() replaces the fixed sleep in the Mac test, per the kosmos#11259 convention in the file (iterations 1 and 2)
