---
pre_challenge: true
method: challenge-loop
branch: askagain-10496
diff_hash: 4114fec7d83398b820bae4e25988a08dd4028c0c740edeefe44df292c07c7a09
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T15:35:42Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes. Round 2 found no BLOCKER and no WARNING. Two NITs are recorded below and kept as they are.

Every round was a fresh blind reviewer on the whole branch, nothing pre-cleared (round 1 Opus, round 2 Sonnet).

**Validation:** `tools/pre-pr.sh` passed on afd480e706 (2036 pass, 0 fail, 121 test files). Before review, all 68 test files that build the instructions block passed (2257 tests). The one failure there was a cwd-relative probe in server.test.js #1304, which passes when run from the repo.
**Mutants:** four, and each turned a test red. They removed the offer, offered it on the person's hold, named the first task's number for several tasks, and removed the instruction.

### Per-Iteration Breakdown

#### Iteration 1 (Opus)
- [WARNING] A bare date is midnight UTC, which the instruction did not say, so agents in the Americas would be asked a day early. Fixed: the instruction now says so and shows a time form.
- [WARNING] No test proved that a re-dated hold comes due again after the first date was told. Fixed: a new test goes through real owed(), holdSet() and setOnHold(), with controls.
- [NIT] The offered command ends the sentence with a period, as the existing close and unhold lines do. Kept: the engine refuses a pasted trailing period with a clear message.
- [NIT] The "beside --suggest" control was loose. Fixed: it is now pinned to within 120 characters of the --suggest sentence.
- No issues found: the command is accepted by both CLIs; reason, mark and answer are kept; a past or malformed date is refused.

#### Iteration 2 (Sonnet)
- No issues found at BLOCKER or WARNING.
- [NIT] Tests 1 to 4 pass hand-built items, though their shape matches owed(). Kept.
- [NIT] On a hold waiting for another task, "a new date" replaces the task condition. That is valid: a hold takes one condition. Kept as it is.

### Final Ledger
- Two blind rounds, converged. The gate is green, and every mutant failed a test.
