---
pre_challenge: true
method: challenge-loop
branch: prepr-9657
diff_hash: db7246fef51d7aa31d70f745d35bc447c29634fada0bb2ef6dfb095d17669a5b
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T00:26:02Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 31 (0 BLOCKERs, 10 WARNINGs, 1 CONVENTION, 20 NITs)
**Fixed:** 9 (and 11 NITs fixed) | **Deferred:** 2 (each re-raised later, deduplicated) | **Asked (awaiting user):** 0

Note: the 6c-bis provenance lookup (git blame against this loop's commits) was NOT run by the orchestrator
in this loop, so every Origin below is recorded BRANCH, the fail-safe value, and Self-generated is "not run".

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** not run (6c-bis skipped; all recorded BRANCH)
- [WARNING] tools/pre-pr-tests.js:65 - readersOf brought back web/ tests that start something or are slow --> FIXED (a0f2cff0a6)
- [WARNING] tools/pre-pr-tests.js:3 - header still listed four rules --> FIXED (a0f2cff0a6)
- [WARNING] tools/pre-pr-tests.js:101 - LEFT TO CI line very long for hub files --> DEFERRED: Splinter's condition (12-01 17:50) requires every left test to be named; lines print last
- [NIT] one file over both limits gave two overlapping LEFT lines --> fixed (merged, a0f2cff0a6)
- [NIT] note said "by name" for a mixed count --> fixed (a0f2cff0a6)
- [NIT] every test file read once per changed file --> fixed (cache, a0f2cff0a6)
- [NIT] a name ending a sentence was not matched --> fixed (a0f2cff0a6)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
**Self-generated:** not run (all recorded BRANCH)
**Duplicates of prior findings:** 1 (long LEFT line, DEFERRED)
- [WARNING] tools/pre-pr-tests.js:79 - cost of reading every test unmeasured --> FIXED (measured, recorded in plan, 64108593b5)
- [CONVENTION] .claude/plans/prepr-9657.md - perturbation record stale --> FIXED (64108593b5)
- [NIT] lookahead rejects 'name'.length forms; [NIT] LEFT reason names both causes; [NIT] changed test file's readers skipped

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** not run (all recorded BRANCH)
**Duplicates of prior findings:** 1 (long LEFT line, DEFERRED)
- [WARNING] tools/pre-pr-tests.js:101 - a common file name pulls in tests about another file of that name --> FIXED (shared name needs folder, 9e2ca7ad7b)
- [WARNING] tools/pre-pr-tests.js:77 - no total cap on rule 5 --> FIXED (MAX_READERS 120, overflow named, 9e2ca7ad7b)
- [NIT] web/ slow check used basename, rule 4 uses path --> fixed (9e2ca7ad7b)
- [NIT] readersOf comment did not cover deleted test files --> fixed (9e2ca7ad7b)
- [NIT] no test on the 7/8-character boundary --> fixed (9e2ca7ad7b)
- [NIT] plan test count ambiguous --> fixed (422a2dfcef, 8790213e79)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** not run (all recorded BRANCH)
- [WARNING] tools/pre-pr-tests.js:choose - a new untracked file sharing a name did not count --> FIXED (1c5b386938)
- [WARNING] tools/pre-pr-tests.js:readerBudget - total spent in changed-file order --> DEFERRED: git path order is deterministic and every test over it is named (plan, ef16ebe0cc)
- [NIT] the picker test names files itself; [NIT] "1 tests" plural

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** not run (all recorded BRANCH)
**Duplicates of prior findings:** 1 (long LEFT line, DEFERRED)
- [WARNING] tools/pre-pr-tests.js:84 - tests chosen by name or require() were charged to MAX_READERS --> FIXED (94cc391351)
- [WARNING] tools/pre-pr-tests.js:110 - folder check passed on the word anywhere in the test --> FIXED (folder must sit next to the name, 94cc391351)
- [NIT] LEFT reason omitted "or is slow" --> fixed (94cc391351)
- [NIT] slice rebuilt per element --> fixed (94cc391351)
- [NIT] plan test count --> fixed (f4b54c9566)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** not run
**Duplicates of prior findings:** 2 (long LEFT line DEFERRED; MAX_READERS order DEFERRED)
**Converged** - no new actionable findings.
- [NIT] folder rule misses paths built from a variable or path.sep (plan's weakest premise)
- [NIT] the real-repository test depends on two named tests existing (has an existence control)
- [NIT] plan reads as a running log

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/pre-pr-tests.js:65 | BRANCH | web/ readers start things | FIXED | a0f2cff0a6 |
| 2 | 1 | WARNING | tools/pre-pr-tests.js:3 | BRANCH | header out of date | FIXED | a0f2cff0a6 |
| 3 | 1 | WARNING | tools/pre-pr-tests.js:101 | BRANCH | long LEFT line | DEFERRED | Splinter: name every left test |
| 4 | 2 | WARNING | tools/pre-pr-tests.js:79 | BRANCH | cost unmeasured | FIXED | 64108593b5 |
| 5 | 2 | CONVENTION | .claude/plans/prepr-9657.md | BRANCH | perturbation record stale | FIXED | 64108593b5 |
| 6 | 3 | WARNING | tools/pre-pr-tests.js:101 | BRANCH | common names collide | FIXED | 9e2ca7ad7b |
| 7 | 3 | WARNING | tools/pre-pr-tests.js:77 | BRANCH | no total cap | FIXED | 9e2ca7ad7b |
| 8 | 4 | WARNING | tools/pre-pr-tests.js:choose | BRANCH | new file not counted as shared | FIXED | 1c5b386938 |
| 9 | 4 | WARNING | tools/pre-pr-tests.js:readerBudget | BRANCH | budget order | DEFERRED | deterministic, overflow named |
| 10 | 5 | WARNING | tools/pre-pr-tests.js:84 | BRANCH | budget charged for name/require picks | FIXED | 94cc391351 |
| 11 | 5 | WARNING | tools/pre-pr-tests.js:110 | BRANCH | folder anywhere | FIXED | 94cc391351 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- lookahead rejects a name followed by .property (iteration 2)
- changed test file's own readers are not searched (iteration 2)
- the picker test file names the files itself, so it selects itself (iteration 4)
- "1 tests" plural (iteration 4)
- paths built from a variable or path.sep are missed (iteration 6)
- real-repository test depends on two named tests (iteration 6)
- plan reads as a running log (iteration 6)

### Strengths (across all iterations)
- Every new rule has a control that can fail in the dangerous direction; each fix was perturbed and reddened (iterations 1 to 6)
- LEFT TO CI is computed after all choosing and lists only tests not chosen another way (iterations 1, 3, 5)
- The real-repository test pins both 12-01 reds against the actual tree with existence controls (iterations 1 to 6)
- Each test file is read once per run; cost measured at about 0.6 s for 200 changed files (iterations 2, 6)

Final validation (6j): test:pre-pr PASSED on HEAD f4b54c9566: 65 test files, 507 tests, 0 failed, 1 skipped; subdir audit clean.
