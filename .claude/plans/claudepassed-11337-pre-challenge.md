---
pre_challenge: true
method: challenge-loop
branch: claudepassed-11337
diff_hash: 74993f7ccff676ba9f17ce86328360013aa37f2866d4d4c2e80619d6f7bdb5b5
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T08:19:40Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped after iteration 8 under the fleet's standing review-loop rule (Splinter, 2026-10-22, restated 2026-10-26): "A review loop stops at 8 rounds unless a BLOCKER is still open. Past 8, WARNINGs go to a follow-up card, not another round." No BLOCKER was open after iteration 1. Iteration 8 raised two WARNINGs: one fixed, one deferred by design; no WARNING is left open for a follow-up card.
**Total findings:** 18 actionable (1 BLOCKER, 17 WARNINGs), plus NITs
**Fixed:** 15 | **Deferred:** 3 | **Asked (awaiting user):** 0

Final validation (6j): the validation helper ran on HEAD 57b274802a through the heavy queue and PASSED (stack typescript, hash 74993f7ccff6 = this diff); subdir audit rc 0. tools/test-promote-run-10350.sh: 108 PASS, all passed. Every fix that added an arm was checked with a mutant that turned that arm red; the file was restored and compared with cmp afterwards.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [BLOCKER] tools/promote-run.sh, tools/test-promote-run-10350.sh: the first commit dropped the exec bit (mode 755 to 644) --> FIXED (4a4715daf7)
- [WARNING] tools/promote-run.sh: a re-run whose pointers an earlier run committed could commit dist/claude-passed.json apart from the pointers --> FIXED (4a4715daf7; decision 7)
- [WARNING] tools/promote-run.sh: an unreadable published copy was reported as "none" --> FIXED (4a4715daf7; now "an unreadable copy", and replaced)
- [WARNING] docs/releasing.md: the flag and its cases were not documented --> FIXED (4a4715daf7)
- [NIT] usage text, 65-byte comment, FIFO read, temp file in dist/, test reason asserts --> fixed

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** 0 of the above
- [WARNING] tools/promote-run.sh (recovery path): a carried dist/claude-passed.json in an unpushed promote commit was pushed unverified --> FIXED (78a4f1b68f; cprecoverbad arm, mutant red)
- [WARNING] tools/promote-run.sh: the file is skipped when the pointers are already committed --> DEFERRED: by design (decision 7, the file only travels with the pointers it was approved with)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/promote-run.sh: the recovery line did not name the carried version --> FIXED (e9b907bb89)
- [WARNING] tools/promote-run.sh: the DONE verdict did not ask for the served file to be checked --> FIXED (e9b907bb89)
- [NIT] NUL bytes, directory in the way, a misnamed arm, a pushed-pointers arm --> fixed

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, NITs
**Self-generated:** 0 of the above
- [WARNING] tools/promote-run.sh (recovery path): a carried version lower than origin's is not re-compared --> DEFERRED at the time (ff-only parent); superseded by iteration 7, which found the hand-rebase route and FIXED it (092b6c0b32)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/promote-run.sh: an empty --claude-passed "" was skipped in silence --> FIXED (d8492e2928; usage error, cpempty arm, mutant red)
- [NIT] double space, trust-boundary comment, docs stop case, cplaterpushed asserts DONE --> fixed

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/promote-run.sh: on the already-live exit a file pushed in this run is not deployed, yet the verdict read as if it were --> FIXED (c2d7981e27; verdict says pushed but NOT deployed, cplive arm, mutant red)
- [NIT] header did not name the one stop; comment on how have is read --> fixed
- [NIT] cp_lower has no digit guard --> left: both inputs are already validated by cp_version

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/promote-run.sh: a re-run deploying an earlier run's pushed pointer commit that carries the file did not name it --> FIXED (092b6c0b32; cppushedcarry arm, mutant red)
- [WARNING] tools/promote-run.sh: after the documented hand rebase, a carried lower version could be pushed without --claude-passed-lower --> FIXED (092b6c0b32; cprecoverlow arms, mutant red)
- [NIT] rollback path untested (directory arm added), CPOUT inside an && chain, docs bullet density --> partly fixed

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the informational-branch comment, written in iteration 7)
- [WARNING] tools/promote-run.sh: the pushed-carried branch should say it only sets CPD and CPOUT --> FIXED (57b274802a)
- [WARNING] tools/promote-run.sh (claude_passed rollback): restoring from HEAD discards uncommitted edits to the file --> DEFERRED: promote-run stops at the start unless the site checkout is clean, so no such edits can exist

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | tools/promote-run.sh | BRANCH | exec bit dropped | FIXED | 4a4715daf7 |
| 2 | 1 | WARNING | tools/promote-run.sh | BRANCH | re-run commits file apart from pointers | FIXED | 4a4715daf7 |
| 3 | 1 | WARNING | tools/promote-run.sh | BRANCH | unreadable copy reported as none | FIXED | 4a4715daf7 |
| 4 | 1 | WARNING | docs/releasing.md | BRANCH | flag undocumented | FIXED | 4a4715daf7 |
| 5 | 2 | WARNING | tools/promote-run.sh | BRANCH | carried file unverified in recovery | FIXED | 78a4f1b68f |
| 6 | 2 | WARNING | tools/promote-run.sh | BRANCH | skip when pointers committed | DEFERRED | by design, decision 7 |
| 7 | 3 | WARNING | tools/promote-run.sh | BRANCH | carried version not named | FIXED | e9b907bb89 |
| 8 | 3 | WARNING | tools/promote-run.sh | BRANCH | verdict omits served-file check | FIXED | e9b907bb89 |
| 9 | 4 | WARNING | tools/promote-run.sh | BRANCH | carried lower version not re-compared | FIXED | 092b6c0b32 (see #14) |
| 10 | 5 | WARNING | tools/promote-run.sh | BRANCH | empty flag silently skipped | FIXED | d8492e2928 |
| 11 | 6 | WARNING | tools/promote-run.sh | BRANCH | already-live verdict implies deploy | FIXED | c2d7981e27 |
| 12 | 7 | WARNING | tools/promote-run.sh | BRANCH | pushed carried file not named on re-run | FIXED | 092b6c0b32 |
| 13 | 7 | WARNING | tools/promote-run.sh | BRANCH | hand-rebased lower version pushed | FIXED | 092b6c0b32 |
| 14 | 8 | WARNING | tools/promote-run.sh | SELF | informational branch comment | FIXED | 57b274802a |
| 15 | 8 | WARNING | tools/promote-run.sh | BRANCH | rollback discards local edits | DEFERRED | clean-checkout stop at start |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] tools/promote-run.sh: cp_lower has no digit guard of its own (iteration 6); inputs come only from cp_version
- [NIT] tools/promote-run.sh: CPOUT is assigned inside a long && chain in the recovery condition (iteration 7)
- [NIT] docs/releasing.md: the --claude-passed text is one dense bullet (iteration 7)
- [NIT] .claude/plans/claudepassed-11337.md: the 64-byte limit is implicit in the regex (iteration 8)

### Strengths (across all iterations)
- cp_version is strict: anchored exact shape, no leading zeros, bounded read, byte count cross-check that catches NULs (iterations 5, 6, 7, 8)
- The file only ever travels in the same commit as the pointers it was approved with (iterations 6, 7, 8)
- Every failure of the given file leaves the published copy alone with one line and never stops a promote; the only stop is a carried file that no longer validates or is lower than origin's (iterations 6, 7)
- Versions compare numerically per part, the write is atomic and rolls back, bash 3.2 safe (iterations 7, 8)
