---
pre_challenge: true
method: challenge-loop
branch: tbunload-11155
diff_hash: 3c154a16d8a33263972af56eaab28c60dba915310ac1571bcfa92b6f157949b8
validation: passed
subdir_audit: passed
timestamp: 2026-12-16T02:22:59Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2 blind rounds, a fresh reader each time.
**Converged:** Yes. Round 2 had no blocker, warning or convention finding. Its wording fixes were not read by a third reader.
**Reviewer models:** opus, opus.
**Total findings:** 7 (0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs)
**Validation:** the repo's pre-PR check passed on head e86820fd8b (base 0a2bc8efd6): 67 test files, 531 tests, 530 pass, 0 fail, 1 skipped. It is the narrow check (guards and tests tied to the changed files), not the whole suite, and it does not run this branch's shell test.
**The shell test, run on its own on the same head:** tools/test-throwaway-board-launchd-10839.sh, 63 of 63. Its opt-in live arm was skipped.
**Live stops on main's code:** 5 stops with the fix, 0 of 13 jobs wrongly called stuck; main without it, 5 of 5 (plan).
**Control:** main's library under this test fails 13 of the 63 checks.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] each job was waited for in turn, and a dead run's stuck job twice in one sweep --> FIXED: every bootout first, then one shared wait; a job given up on is not waited for again
- [WARNING] any failed look counted as unloaded --> FIXED: only exit 113 means gone
- [NIT] TB_UNLOAD_S was not checked --> FIXED: anything but whole seconds reads as 25
- [NIT] a test comment claimed too much --> reworded; round 2 found it still too strong

#### Iteration 2
**Reviewer model:** opus, after the rebase onto main
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
- [NIT] the same test comment --> FIXED
- [NIT] jobs found only through a dead folder's hash get one wait per folder --> KEPT: rare and on the safe side (plan)
- [NIT] "is still loaded" when the look itself failed --> FIXED: "is still loaded, or could not be confirmed gone"
