---
pre_challenge: true
method: challenge-loop
branch: boardsettings-10517
diff_hash: b324ef5a904a592933b992e475d8fef17da7303a6ed85cd7d15ecaf8d0561f23
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T02:18:43Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5 (rounds 1 to 3 before the rebase onto main after #10526 merged; rounds 4 and 5 after it)
**Converged:** Yes (iteration 5: no new actionable finding)
**Total findings (rounds 4 and 5):** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 7 NITs; one synthetic BLOCKER from the final validation
**Fixed:** 2 WARNINGs, 1 CONVENTION, 2 NITs, the validation BLOCKER | **Deferred:** 2 WARNINGs (by design, measured), 5 NITs | **Asked:** 0

Rounds 1 to 3 (settings.json by an allowlist of keys, instruction-adds left out, the onboarding flag stripped, the
left-out lines name the settings) are in the commits named "Slice 2 review 1" to "review 3". Decisions for rounds 4 and
5 are in .claude/plans/boardsettings-10517.md. Final validation on this head: pre-pr passed (90 test files and the
gates); the 48 backup and restore test files plus engine.reachable ran before it (1,149 tests, 0 failed).

### Per-Iteration Breakdown

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/backupboard.js:237 - settings.json left the computer whole; only restore kept SETTINGS_KEYS --> FIXED (0d0e084f25: stored with SETTINGS_KEYS only via backupsnapshot keepKeys; test opens the sealed chunks; mutation control red without the filter)
- [WARNING] engine/restoreworld.js:441 - a settings-only backup is refused whole by a Kosmos that has rooms --> DEFERRED: by design, rooms mean the Kosmos is in use
- [WARNING] engine/backuptick.js:143 - left-out lines named every group whatever the backup held --> FIXED (0d0e084f25: boardWhat; tested for all three)
- [CONVENTION] .claude/plans/boardsettings-10517.md:3 - plan still listed instruction-adds --> FIXED (recorded in the plan)
- [NIT] engine/restoreworld.js:498 - reason named settings when none came back --> FIXED (0d0e084f25)
- [NIT] engine/restoreworld.js:412 - two pictures inside one backup
- [NIT] engine/backupboard.js:240 - setupAssistant's asked comes back
- [NIT] engine/backupboard.js:285 - wordsNameSettings matches any line with "settings"

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT (plus 1 WARNING and 2 NITs duplicating iteration 4)
**Self-generated:** 0 of the above
- [WARNING] engine/restoreworld.js:526 - settings.json restored all or nothing --> DEFERRED, measured: finishBoard runs only inside the restore, into the Kosmos the restore made, before it starts
- [NIT] engine/backupboard.js:70 - slice 2 comment read badly --> FIXED (69b5c50c4d)
- [BLOCKER] final-validation: web.personalbackup-job-7404 (a new skip reason with no page words) --> FIXED (2d78bbb02e: the existing "could not be read" reason)
**Converged** - no new actionable findings from the reviewer; the validation fix re-ran clean.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 4 | WARNING | engine/backupboard.js:237 | BRANCH | settings.json uploaded whole | FIXED | 0d0e084f25 |
| 2 | 4 | WARNING | engine/restoreworld.js:441 | BRANCH | settings-only refused by a used Kosmos | DEFERRED | by design |
| 3 | 4 | WARNING | engine/backuptick.js:143 | BRANCH | left-out lines name every group | FIXED | 0d0e084f25 |
| 4 | 4 | CONVENTION | .claude/plans/boardsettings-10517.md:3 | BRANCH | plan out of date | FIXED | 0d0e084f25 |
| 5 | 5 | WARNING | engine/restoreworld.js:526 | BRANCH | settings.json all or nothing | DEFERRED | restore writes into its own new Kosmos |
| 6 | 5 | BLOCKER | final-validation | BRANCH | skip reason with no page words | FIXED | 2d78bbb02e |

### NITs (non-blocking, across all iterations)
- [NIT] restoreworld.js:498 reason wording (iteration 4, fixed)
- [NIT] restoreworld.js:412 two pictures in one backup (iteration 4)
- [NIT] backupboard.js:240 setupAssistant asked (iteration 4)
- [NIT] backupboard.js:285 words match (iteration 4)
- [NIT] backupboard.js:70 comment wording (iteration 5, fixed)

### Strengths (across all iterations)
- Settings ride the same allowlisted board root, checked at backup and again at restore; the never-list files are each tested as refused (iteration 4).
- Tests use the real you and personlanguage modules on both computers, with controls that can fail (iterations 4 and 5).
- Secrets filtered at both ends, and a file that is not a readable JSON object is skipped, never stored whole (iteration 5).
