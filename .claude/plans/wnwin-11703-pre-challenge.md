---
pre_challenge: true
method: challenge-loop
branch: wnwin-11703
diff_hash: 4931a07c1c1e599cf0620fe421af3f9b57938ca4a005e3916baa7d33447a4d10
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T07:38:20Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 14 (1 BLOCKER, 7 WARNINGs, 0 CONVENTIONs, 6 NITs)
**Fixed:** 12 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] tools/whats-new-check.js:71 - reading the pool by default exits 2 for a tree with no pool (test-whats-new-optout-10252 fixtures) --> FIXED (5ed26252ae: the pool read is removed from whats-new-check.js)
- [WARNING] tools/whats-new-check.js:72 - path comparison skips the pool through a symlinked path (the frozen tree under /var) --> FIXED (5ed26252ae: removed)
- [WARNING] tools/whats-new-check.js:99 - exit 3 for a pool mismatch makes the opt-out note say "no window" --> FIXED (5ed26252ae: removed)
- [WARNING] test:83 - committed-pair test only took the default-file path --> FIXED (5ed26252ae: the test now reads the committed pair directly)
- [WARNING] test:83 - the plan did not say a red lands on every PR --> FIXED (5ed26252ae: weakest premise in the plan)
- [NIT] comments overclaimed "an earlier prod version" (removed with the rewrite)
- [NIT] "shown in <pool>" wording for a missing shownIn (removed with the rewrite)

Follow-up from iteration 1: release.sh's freshness check (kosmos#7617) already refuses this drift at a cut; measured on ac8c4b744d (the pool builds one line, the window had two). The branch became a pull-request test only.

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] test:25 - holding a line the window shows reds every PR --> FIXED (39ca5a72d9: failure message and plan name it)
- [WARNING] test:23 - Windows-only shownIn can make a transient red --> FIXED (39ca5a72d9: plan names it)
- [NIT] test:55 - abbreviated shas in the history arm (fixed: full shas)
- [NIT] test:49 - unverified fetch-depth claim (fixed: names the workflow)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the fetch-depth comment written in 39ca5a72d9)
- [WARNING] test:56 - partial clone fetches past contents; test.yml's list of such readers omits this test --> FIXED (955423deb5: added to the list, comment corrected)
- [NIT] test:9 - "8 hours" was about 7 (fixed: "overnight")
- [NIT] test:23 - no arm for shown with no shownIn (fixed: arm added)
- [NIT] plan:13 - kosmos#7349 early check not named (fixed)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (a red on every PR after one careless pool edit: iteration 2's finding, resolved by the failure message and the plan's stated weakest premise; the reviewer calls it accepted risk)
- [NIT] test:61 - history arm skips quietly if the commits vanish
- [NIT] test.yml:353 - comment list is unpinned (nothing reads it)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | tools/whats-new-check.js:71 | BRANCH | missing pool exits 2 | FIXED | 5ed26252ae |
| 2 | 1 | WARNING | tools/whats-new-check.js:72 | BRANCH | symlinked path skips pool | FIXED | 5ed26252ae |
| 3 | 1 | WARNING | tools/whats-new-check.js:99 | BRANCH | exit 3 misreads as no window | FIXED | 5ed26252ae |
| 4 | 1 | WARNING | test:83 | BRANCH | default-file path only | FIXED | 5ed26252ae |
| 5 | 1 | WARNING | test:83 | BRANCH | every-PR red undocumented | FIXED | 5ed26252ae |
| 6 | 2 | WARNING | test:25 | BRANCH | held line reds every PR | FIXED | 39ca5a72d9 |
| 7 | 2 | WARNING | test:23 | BRANCH | Windows-only shownIn transient red | FIXED | 39ca5a72d9 |
| 8 | 3 | WARNING | test:56 | SELF | partial-clone readers list omits test | FIXED | 955423deb5 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- comments overclaimed the earlier-version rule (iteration 1, removed)
- shown with no shownIn wording (iteration 1, removed)
- abbreviated shas (iteration 2, fixed)
- fetch-depth claim unverified (iteration 2, fixed)
- duration "8 hours" (iteration 3, fixed)
- no arm for shown without shownIn (iteration 3, fixed)
- plan omitted the kosmos#7349 check (iteration 3, fixed)
- history arm skips quietly on a rewritten history (iteration 4)
- test.yml comment list unpinned (iteration 4)

### Strengths (across all iterations)
- The rule is narrower than the cut's equality, so pool lines added between cuts do not red PRs (iterations 1 to 4)
- History arm runs on the real red commit with two real controls (iterations 1, 3, 4)
- Mutation with the rule off fails the rule and history tests (measured by the author)
- Wired into CI with no registration list to edit; not macOS-only (iteration 3)
