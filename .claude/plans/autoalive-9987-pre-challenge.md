---
pre_challenge: true
method: challenge-loop
branch: autoalive-9987
diff_hash: 8a26fe501fe31326837668a8d969a5d68e9ecd91a284e70695a9b42c694ce9fe
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo type-check step; validated instead by running every update test file that touches the changed functions, and the policy tests, listed below)
subdir_audit: passed
timestamp: 2026-12-05T08:14:44Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3 (a fresh blind reviewer each round, given the code and the card)
**Converged:** Yes. Round 3 found nothing above NIT; its comment NIT is fixed.

#### Iteration 1
- [WARNING] the swap-began control planted a journal that read as unreadable, so it exercised the unreadable branch, not the past-staged one. FIXED: a VALID journal advanced to stopping, and the unreadable case as its own test.
- [NIT] the stamp's time is the witness's, not the attempt's start. Kept (matches this life's in-memory hold).

#### Iteration 2
- [WARNING] the test could reach this machine's real update anchor when run inside a named Kosmos (its markers take the sandbox root back out). FIXED: the markers are stripped and the anchor is asserted inside the sandbox before any write.
- [NIT] the witness call was not wrapped. FIXED (best effort).
- [NIT] no test plants a journal at staged (the no-journal tests cover the same branch). Kept.

#### Iteration 3
- No issues above NIT.
- [NIT] a comment said the journal is read from the install root (it is the update anchor). FIXED.
- [NIT] a helper slow past the witness window loses its record. Stated in the plan.

## Validation run on this box
- engine/update-autoalive-win32-9987.test.js 6/6; tests 1 and 2 fail on the old code.
- Every update test file that touches noteAutoEndedAlive, the witness, noteAutoUpdateAtBoot, install.auto or setWindowsInstaller, plus the policy tests: 191 tests, 172 pass, 19 skipped, 0 fail.
