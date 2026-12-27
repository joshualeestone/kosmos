---
pre_challenge: true
method: challenge-loop
branch: heldshots-11466
diff_hash: 3f81816ca750ee18876f0441bfc4fca94b6d128c1fb8197d103584ec9cfe22b7
validation: passed
subdir_audit: passed
timestamp: 2026-12-27T13:22:47Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 2 BLOCKERs, 5 WARNINGs, 1 CONVENTION, 15 NITs
**Fixed:** 8 (plus 7 NITs) | **Deferred:** 0 | **Asked (awaiting user):** 0

After convergence the branch was squashed onto its merge-base and rebased onto origin/main aec500694b; main had not touched the changed files, and their content is identical to the reviewed head b10e7f23d7.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 2 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] DesignShotsUITests.swift:540 - the failed-line control matched case-sensitively; the spoken label is lower case --> FIXED (CONTAINS[c], ce5c0acfe4)
- [BLOCKER] DesignShotsUITests.swift:542 - the held checks could not fail on a returned note --> FIXED (ce5c0acfe4, then the suffix check)
- [WARNING] DesignShotsUITests.swift:527 - the control's comment claimed it proves notes are drawn --> FIXED (reworded)
- [NIT] ios.yml job comment still said 75; loop indentation; how much the branch adds --> fixed

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] DesignShotsUITests.swift:544 - only the old "waiting to send" wording was caught --> FIXED (the held label must end with its words, 620861169f)
- [NIT] indentation; the failed row's isHittable --> fixed

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 2 of the above
- [WARNING] DesignShotsUITests.swift:488 - doubled #11028 passes against the 420 s per-test stop --> FIXED (measured 46.7 s and 59.3 s on run 52094059113, recorded in the plan)
- [WARNING] BoardClient.swift:2177 - the question-form shot is the phone's fallback, unsaid --> FIXED (166e786efb)
- [CONVENTION] plan described the older held assertion --> FIXED
- [NIT] question shot not checked on screen --> fixed

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] BoardClient.swift:2457 - KOSMOS_SAMPLE_HELD already switches #7072's held room --> FIXED (renamed KOSMOS_SAMPLE_HELD_DM, b10e7f23d7)
- [NIT] stale 75 in ui-sample.sh; reason-text comment; "blue" --> fixed

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | DesignShotsUITests.swift:540 | BRANCH | case-sensitive control | FIXED | ce5c0acfe4 |
| 2 | 1 | BLOCKER | DesignShotsUITests.swift:542 | BRANCH | held checks could not fail | FIXED | ce5c0acfe4 |
| 3 | 1 | WARNING | DesignShotsUITests.swift:527 | BRANCH | control comment overclaimed | FIXED | ce5c0acfe4 |
| 4 | 2 | WARNING | DesignShotsUITests.swift:544 | SELF | only one note wording caught | FIXED | 620861169f |
| 5 | 3 | WARNING | DesignShotsUITests.swift:488 | SELF | per-test stop | FIXED | measured, plan |
| 6 | 3 | WARNING | BoardClient.swift:2177 | SELF | fallback unsaid | FIXED | 166e786efb |
| 7 | 3 | CONVENTION | heldshots-11466.md:12 | BRANCH | stale plan line | FIXED | 166e786efb |
| 8 | 4 | WARNING | BoardClient.swift:2457 | BRANCH | switch name collision | FIXED | b10e7f23d7 |

### NITs (non-blocking, left as they are)
- [NIT] ui-sample.sh:694 - the 90 is the UIKit job's; the plain arm's job is still 75 (iteration 5)
- [NIT] heldshots-11466.md:7 - two parentheticals in a row (iteration 5)
- [NIT] BoardClient.swift:2454 - a comment line wider than its neighbours (iteration 5)
- [NIT] counts.waiting stays 6 with Farah on the form; no shot shows the badge (iteration 3)

### Strengths (across all iterations)
- Each new check has a control that can fail the other way: the undelivered row's note, and the question-form pair whose control says Issue (iterations 2 to 5)
- The sample hooks are exact-key lookups inside the Debug sample block and change nothing unless set (iterations 4, 5)
- The #11028 dark loop keeps every light assertion and name, and keep()'s brightness check proves each dark picture dark (iterations 1 to 5)
