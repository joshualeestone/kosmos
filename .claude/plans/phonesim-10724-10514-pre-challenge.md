---
pre_challenge: true
method: challenge-loop
branch: phonesim-10724-10514
diff_hash: a364cf34e29583b135d8dfab732998dbe0a3777bbd66154a4eee2e355bc3e512
validation: passed
subdir_audit: passed
timestamp: 2026-12-26T18:37:53Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 29 (1 BLOCKER, 11 WARNINGs, 0 CONVENTIONs, 17 NITs)
**Fixed:** 12 actionable, plus 12 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

Origin column: every finding is recorded BRANCH. The blame lookup was not run per finding at the time, and lines
have moved since, so by the fail-safe rule none is claimed SELF. Several round 2 to 4 findings sat in code the
previous round's fix had written (the scroll helper in particular), which is the kosmos#120 pattern on code, not on
comments: each was fixed in code.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 recorded (see the Origin note)
- [BLOCKER] ios/KosmosUITests/CommunityRestoreUITests.swift:27 - Community switch read after scrolling far below it; a lazy List drops it --> FIXED (a234ca4c64)
- [WARNING] ios/KosmosUITests/CommunityRestoreUITests.swift:40 - control asserts absence before the footer is drawn, cannot fail --> FIXED (a234ca4c64)
- [WARNING] ios/KosmosUITests/CommunityRestoreUITests.swift:19 - 8 swipes may stop short of the footer --> FIXED (a234ca4c64)
- [WARNING] ios/KosmosUITests/CommunityRestoreUITests.swift:25 - comment claims an upper bound (Language) nothing checks --> FIXED (a234ca4c64)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:609 - shot may show neither line; nothing checked before keep --> FIXED (a234ca4c64)
- [NIT] ios/LogicTests/automation/main.swift:188 - only dailyReport compared, not every other box --> FIXED (a234ca4c64)
- [NIT] ios/KosmosUITests/DesignShotsUITests.swift:579 - no wait for the task page to draw --> FIXED (a234ca4c64)
- [NIT] .claude/plans/phonesim-10724-10514.md:36 - launch count wrong --> FIXED (a234ca4c64)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 recorded (see the Origin note)
- [WARNING] ios/KosmosUITests/CommunityRestoreUITests.swift:69 - full swipes can fling past Language with no way back --> FIXED (a7a9b7c96f)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:618 - shot asserts only the sentence, not the fold, Language or pointer --> FIXED (a7a9b7c96f)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:578 - no wait for the Tasks list before swiping --> FIXED (a7a9b7c96f)
- [NIT] ios/KosmosUITests/DesignShotsUITests.swift:591 - after-shot words checked for existence only --> FIXED (a7a9b7c96f)
- [NIT] ios/Kosmos/AutomationLogic.swift:400 - constant between the doc comment and its function --> FIXED (a7a9b7c96f)
- [NIT] ios/KosmosUITests/DesignShotsUITests.swift:607 - scroll block duplicated --> FIXED (a7a9b7c96f, shared CommunityFoot.swift)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 recorded (see the Origin note)
- [WARNING] ios/KosmosUITests/CommunityFoot.swift:6 - drag from x 0.5 with no slow velocity or hold: can fling or open a row's menu --> FIXED (0f74c2d609)
- [WARNING] ios/KosmosUITests/CommunityFoot.swift:30 - bracketing fold and Language only works if both fit one screen --> FIXED (0f74c2d609)
- [NIT] ios/KosmosUITests/CommunityRestoreUITests.swift:51 - Settings row reached with bare swipes --> FIXED (0f74c2d609)
- [NIT] ios/KosmosUITests/CommunityRestoreUITests.swift:28 - keepAlways screenshot in an arm that never exports --> FIXED (0f74c2d609)
- [NIT] ios/KosmosUITests/DesignShotsUITests.swift:586 - Mark as done checked for existence only --> FIXED (0f74c2d609)
- [NIT] ios/KosmosUITests/CommunityRestoreUITests.swift:24 - lines checked for existence, not hittable --> FIXED (0f74c2d609)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 recorded (see the Origin note)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:584 - accept scroll stops before Mark as done is on screen --> FIXED (ca93dcc535)
- [WARNING] ios/KosmosUITests/CommunityFoot.swift:31 - one capped correction can leave the fold low and Language under the tab bar --> FIXED (ca93dcc535)
- [NIT] ios/tools/ui-sample.sh:134 - "under the Community switch" is the wrong placement --> FIXED (ca93dcc535)
- [NIT] ios/tools/ui-sample.sh:136 - say which half and watch its time --> FIXED (ca93dcc535, comment says read its time on the first hosted run)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | CommunityRestoreUITests.swift:27 | BRANCH | switch read after it is dropped | FIXED | a234ca4c64 |
| 2 | 1 | WARNING | CommunityRestoreUITests.swift:40 | BRANCH | control could not fail | FIXED | a234ca4c64 |
| 3 | 1 | WARNING | CommunityRestoreUITests.swift:19 | BRANCH | swipe budget short | FIXED | a234ca4c64 |
| 4 | 1 | WARNING | CommunityRestoreUITests.swift:25 | BRANCH | unchecked upper bound | FIXED | a234ca4c64 |
| 5 | 1 | WARNING | DesignShotsUITests.swift:609 | BRANCH | shot unchecked | FIXED | a234ca4c64 |
| 6 | 2 | WARNING | CommunityRestoreUITests.swift:69 | BRANCH | fling past Language | FIXED | a7a9b7c96f |
| 7 | 2 | WARNING | DesignShotsUITests.swift:618 | BRANCH | shot asserts too little | FIXED | a7a9b7c96f |
| 8 | 2 | WARNING | DesignShotsUITests.swift:578 | BRANCH | no wait for Tasks list | FIXED | a7a9b7c96f |
| 9 | 3 | WARNING | CommunityFoot.swift:6 | BRANCH | drag shape flings or opens menu | FIXED | 0f74c2d609 |
| 10 | 3 | WARNING | CommunityFoot.swift:30 | BRANCH | bracketing depends on screen size | FIXED | 0f74c2d609 |
| 11 | 4 | WARNING | DesignShotsUITests.swift:584 | BRANCH | Mark as done off screen | FIXED | ca93dcc535 |
| 12 | 4 | WARNING | CommunityFoot.swift:31 | BRANCH | single capped correction | FIXED | ca93dcc535 |

### NITs (non-blocking, across all iterations)
- Iterations 1 to 4: 12 NITs, all fixed (listed per iteration above).
- [NIT] DesignShotsUITests.swift:589 - "Build accepted" hittable read before Accept finishes leaving (iteration 5)
- [NIT] DesignShotsUITests.swift:576 - before-shot does not check the "marked built" line (iteration 5)
- [NIT] DesignShotsUITests.swift:575 - Tasks-list wait is weak, copied from TaskPageActionsUITests (iteration 5)
- [NIT] CommunityFoot.swift:37 - a very small correction drag may move nothing; harmless (iteration 5)
- [NIT] CommunityFoot.swift:16 - first use of automation-language-choice; note which branch matched on the first hosted run (iteration 5)

### Strengths (across all iterations)
- The sample sentence is pinned word for word to the engine's RESTORE_HOLD_WORDS, parsed back, and the switch changes no other box (iterations 1 to 5)
- The control runs the same queries at the same proven place, so it can fail (iterations 3 to 5)
- Frame order (fold, sentence, pointer, Language) checks the footer specifically (iterations 3, 5)
- KOSMOS_SAMPLE_RESTORE is Debug-only and sample-path-only (all iterations)
- Class counts match (CommunityRestoreUITests:2, DesignShotsUITests:20) and the plan matches the code (all iterations)
