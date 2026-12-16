---
pre_challenge: true
method: challenge-loop
branch: mssource-11308
diff_hash: 1d8202ac6f85ee6badf3981a0141ae2dbc103403513ddc470754a5064cf79da4
validation: passed
subdir_audit: passed
timestamp: 2026-12-16T17:18:14-0600
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 16 (0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 13 NITs)
**Fixed:** 2 | **Deferred:** 1 | **Asked (awaiting user):** 0

Final validation on 8ca6e7436e: 525 tests, 524 passed, 0 failed, 1 skipped, gates included; the CLAUDE.md audit passed. The full
validation ran once, on the converged commit; between rounds only the script's own test ran.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/ci-ubuntu-sources.sh:25 - the host match is lowercase only and ignores ports --> FIXED for capitals (0b0fb0b645); a port leaves the source on, as today
- [WARNING] tools/ci-ubuntu-sources.sh:23 - a Microsoft line in sources.list itself is not looked for --> DEFERRED: the runner keeps it in a file of its own (the failed run's own log); the plan names it as the weakest premise

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- Two NITs taken in 46276f2758: the script says what it took off, and the plan names the installer workflow left out

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (the sources.list line, deferred in iteration 1)
- [WARNING] .github/workflows/test-linux-setup-4920.yml:106 - gets the change while the other installer workflow does not, and the plan did not say why --> FIXED in the plan (8ca6e7436e)
- One NIT taken in 8ca6e7436e: a test for another source that is only a comment

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged**: no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/ci-ubuntu-sources.sh:25 | BRANCH | capitals and ports in the host | FIXED | 0b0fb0b645 (capitals) |
| 2 | 1 | WARNING | tools/ci-ubuntu-sources.sh:23 | BRANCH | sources.list itself not read | DEFERRED | the runner uses a file of its own |
| 3 | 3 | WARNING | .github/workflows/test-linux-setup-4920.yml:106 | BRANCH | why this installer job and not the other | FIXED | 8ca6e7436e (plan) |

### NITs left as they are (iteration 4)
- [NIT] .claude/plans/mssource-11308.md:14 - linux-promote-check-7933.yml also runs the served installer without this script, so a 403 there can still stop it
- [NIT] tools/ci-ubuntu-sources.sh:8 - the older comment "If one is, it changes nothing" now means it writes no Ubuntu source
- [NIT] tools/ci-ubuntu-sources.sh:28 - no test for a rename that fails
- [NIT] tools/test-ci-ubuntu-sources-10658.sh:2 - the header does not mention the Microsoft cases

### Strengths
- Only a file that names nothing but Microsoft's host is taken off; anything unexpected is left on
- The tests fail against the old script
