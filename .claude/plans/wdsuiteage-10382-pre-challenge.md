---
pre_challenge: true
method: challenge-loop
branch: wdsuiteage-10382
diff_hash: e5a3b7e511197d2e2b4844b37ae0b40b28a9e350ce4edca1dffead12f393385a
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T00:57:08Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes (iteration 5 returned NITs only)
**Total findings:** 9 actionable (1 BLOCKER, 7 WARNINGs, 1 CONVENTION) plus NITs
**Fixed:** 9 | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation: tools/pre-pr.sh passed at 885758ce (72 test files and the guards).
tools.run-tests-file-timeout-6668.test.js 20 of 20; tools.run-tests-winwd-9278.test.js 2 pass, 3 Windows-only skips.
Mutants: the cap removed, two 10382 arms red; every file timed from 0, the long-suite arm red.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] tools/run-tests.sh: holding a file to the suite's age stops protecting it once the suite outlives the limit --> FIXED (47f30252, per-file first-seen bound)
- [WARNING] tools/run-tests.sh: the mismatch line printed an empty name for a file that had exited --> FIXED (47f30252)
- [CONVENTION] tools/run-tests.sh header: the one-minute slack was unstated --> FIXED (47f30252)

#### Iteration 2
**Reviewer model:** sonnet
**Self-generated:** 2
- [WARNING] tools/run-tests.sh: "one tick before first seen" fails when a look is stretched (TERM grace), so a bound could be below the true age --> FIXED (9007c6e7, bound from the previous good snapshot)
- [WARNING] tools/run-tests.sh: one empty ps snapshot wiped the record --> FIXED (9007c6e7)

#### Iteration 3
**Reviewer model:** opus
**Self-generated:** 2
- [WARNING] tools/run-tests.sh: pid@lstart key can change under a running file on Linux (lstart recomputed from a clock-stepped boot time) --> FIXED (bcc54ade, record keyed on pid alone)
- [WARNING] tools/run-tests.sh: "node is a second old when found" fails once the search slows to one look per tick --> FIXED (bcc54ade, start point is the look before)

#### Iteration 4
**Reviewer model:** sonnet
**Self-generated:** 1
- [BLOCKER] tools.run-tests-winwd-9278.test.js: matches the watchdog start line exactly; the new SECONDS argument broke it --> FIXED (3d35d877)
- [WARNING] .claude/plans/wdsuiteage-10382.md: implied the cap covers a forward clock step --> FIXED (3d35d877)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
**Converged** - no new actionable findings. (Three wording NITs fixed in 885758ce.)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/run-tests.sh | BRANCH | suite-age bound fails on long suites | FIXED | 47f30252 |
| 2 | 1 | WARNING | tools/run-tests.sh | BRANCH | empty name for an exited file | FIXED | 47f30252 |
| 3 | 1 | CONVENTION | tools/run-tests.sh | BRANCH | slack unstated in header | FIXED | 47f30252 |
| 4 | 2 | WARNING | tools/run-tests.sh | SELF | one-tick bound short under a long look | FIXED | 9007c6e7 |
| 5 | 2 | WARNING | tools/run-tests.sh | SELF | empty ps wiped the record | FIXED | 9007c6e7 |
| 6 | 3 | WARNING | tools/run-tests.sh | SELF | lstart key changes under a clock step | FIXED | bcc54ade |
| 7 | 3 | WARNING | tools/run-tests.sh | SELF | first start point too late | FIXED | bcc54ade |
| 8 | 4 | BLOCKER | tools.run-tests-winwd-9278.test.js | BRANCH | start-line regex broken by new argument | FIXED | 3d35d877 |
| 9 | 4 | WARNING | .claude/plans/wdsuiteage-10382.md | SELF | clock-step coverage overstated | FIXED | 3d35d877 |

### NITs (non-blocking, across all iterations)
- [NIT] tools/run-tests.sh header: "two" lines should be three; "once per process" should be once per pid (iteration 5, fixed)
- [NIT] plan: a missed pgrep or a partial ps snapshot can shorten a bound (iteration 5, recorded as a premise)
- [NIT] tools.run-tests-file-timeout-6668.test.js: the outlasted-the-limit control times the whole runner (iteration 5; recorded in the plan)
- [NIT] tools/run-tests.sh: `said` is never pruned; `sk` is unused (iterations 2, 4)

### Strengths (across all iterations)
- The cap is min(etime, the watchdog's own count): when ps is right nothing changes, so a real hang is still stopped on time (the CONTROL arm proves it with the day-old ps)
- Every failure path lands on the safe side: an empty snapshot keeps the record, a reused pid inherits the older time
- Each new arm asserts the fake ps was actually queried, so a PATH slip cannot pass quietly
