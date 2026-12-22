---
pre_challenge: true
method: challenge-loop
branch: duotabs-11677
diff_hash: fdd103515bf9eb4d40f1be1d73c60275258b6b9aca845c8dc2ef20bace5c514d
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T15:04:11Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9
**Converged:** No - stopped under Splinter's standing usage rule (10-22, 10-26): at most 8 review rounds unless a BLOCKER is open. Round 9 ran because CI (probe run 51083128961) found a BLOCKER after round 8; it was fixed and proven green (run 51086710684), and round 9 raised no new BLOCKER.
**Total findings:** 26 actionable (1 BLOCKER from CI, 21 WARNINGs, 4 CONVENTION/NIT taken as fixes) plus NITs
**Fixed:** 22 | **Deferred:** 4 | **Asked (awaiting user):** 0

Validation after every fixing round: 537 pass, 0 fail, audit clean (validations 1 to 10, the last on dcb5d113ce).
Behaviour proven on CI's hosted Mac through the probe branch duotabs-11677-probe (this branch plus a push trigger, never merged): runs 51077615664, 51083128961 and 51086710684.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] .github/workflows/ios-duo.yml - standard-iPhone job depends on unmerged #11712 --> FIXED (db4164e384: job dropped)
- [WARNING] .github/workflows/ios-duo.yml - hosted-Mac cost on every iOS PR with no end --> FIXED (db4164e384: job dropped, trigger narrowed)
- [WARNING] ios/KosmosUITests/DuoTabsUITests.swift - isHittable cannot prove "nothing drawn over" --> FIXED (db4164e384: wording says what it checks)
- [NIT] dead UI-TREE match, pose not stated, header wording --> fixed in db4164e384

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ios-duo.yml - the 27.0 arm never proves its SDK differs --> FIXED (336e2cd1d7: SDK version asserted per arm)
- [WARNING] ios-duo.yml - the 27.0 control arm can redden the advisory job --> DEFERRED: advisory; a red control means the 27.0 build broke, which is worth seeing
- [WARNING] ios-duo.yml - path filter misses files --> FIXED (336e2cd1d7: trade stated; later paths added)
- [WARNING] DuoTabsUITests.swift - tab lookup can take a nav-bar button --> FIXED (336e2cd1d7)
- [WARNING] DuoTabsUITests.swift - row edge counts off-screen cells --> FIXED (336e2cd1d7)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] DuoTabsUITests.swift - assertions at HEAD never ran on CI --> FIXED (probe run 51077615664 green on both arms)
- [WARNING] ios-duo.yml - nothing proves the 27.2 arm asserted --> FIXED (ffcaf26501: per-arm marker line required)
- [NIT] only a 27.2 Duo picked and printed; archive workflow dropped from trigger; plan wording --> fixed in ffcaf26501

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the toolbar exclusion later proved wrong; see iteration 9)
- [WARNING] ios-duo.yml - SDK guard may fail a correct 27.2 build --> DEFERRED: measured false, run 51077615664 printed SDK 27.0 and 27.2
- [WARNING] DuoTabsUITests.swift - one-column check on exact minX --> FIXED (3583e32a19: centres within 2 points)
- [WARNING] DuoTabsUITests.swift - toolbar buttons could pass as tabs --> FIXED (3583e32a19), then REVERTED in 6a56afc007 (it removed the real tabs on 27.2)
- [NIT] find | head under pipefail, plan step ref --> fixed in 3583e32a19

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] ios-duo.yml - runs on nearly every iPhone PR --> FIXED (8ee8be471e: ui-ready gate, own repo only)
- [WARNING] the 27.0 control is never read --> FIXED (8ee8be471e: asserts the opposite layout)
- [NIT] trigger paths, missing Xcode, same-named page button --> fixed in 8ee8be471e

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the labeled trigger from iteration 5)
- [WARNING] ios-duo.yml - another label's run cancels a real run --> FIXED (8b91b74430: own concurrency group)
- [WARNING] ios-duo.yml - workflow-token labels start nothing --> FIXED (8b91b74430: stated)
- [NIT] plan test name --> fixed in 8b91b74430

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] ios-duo.yml - BoardClient.swift (sample agents) not a trigger path --> FIXED (128a0e3aea)
- [NIT] control lacks the third predicate; bootstatus error --> fixed in 128a0e3aea

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (iteration 7's message, iteration 5's trigger)
- [WARNING] DuoTabsUITests.swift - control's failure message said the opposite --> FIXED (a6baf17223)
- [WARNING] ios-duo.yml - other labels leave a skipped line --> FIXED (a6baf17223: stated)
- [NIT] chat test passes with no expectation --> fixed in a6baf17223 (XCTSkip)

#### CI finding after iteration 8
- [BLOCKER] DuoTabsUITests.swift - run 51083128961: built with 27.2 the tab lookup found no tab, because iteration 4 excluded toolbar buttons and 27.2's strip tabs are found there --> FIXED (6a56afc007), proven by run 51086710684 (both arms 2 of 2)

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] DuoTabsUITests.swift - the fixed lookup not yet seen passing on 27.2 --> FIXED (run 51086710684 green, recorded in the plan, dcb5d113ce)
- [WARNING] plan - cited runs measured older commits --> FIXED (dcb5d113ce: which commit each run measured)
- [NIT] plan Files section --> fixed in dcb5d113ce

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios-duo.yml | BRANCH | standard job needs unmerged #11712 | FIXED | db4164e384 |
| 2 | 1 | WARNING | ios-duo.yml | BRANCH | hosted-Mac cost, no end | FIXED | db4164e384 |
| 3 | 1 | WARNING | DuoTabsUITests.swift | BRANCH | isHittable overclaims | FIXED | db4164e384 |
| 4 | 2 | WARNING | ios-duo.yml | BRANCH | control SDK not proven different | FIXED | 336e2cd1d7 |
| 5 | 2 | WARNING | ios-duo.yml | BRANCH | control can redden advisory job | DEFERRED | advisory; a red control is informative |
| 6 | 2 | WARNING | ios-duo.yml | BRANCH | path filter gaps | FIXED | 336e2cd1d7, 128a0e3aea |
| 7 | 2 | WARNING | DuoTabsUITests.swift | BRANCH | nav-bar button as tab | FIXED | 336e2cd1d7 |
| 8 | 2 | WARNING | DuoTabsUITests.swift | BRANCH | off-screen cells in edge | FIXED | 336e2cd1d7 |
| 9 | 3 | WARNING | DuoTabsUITests.swift | BRANCH | HEAD never ran on CI | FIXED | runs 51077615664, 51086710684 |
| 10 | 3 | WARNING | ios-duo.yml | BRANCH | 27.2 arm may not assert | FIXED | ffcaf26501 |
| 11 | 4 | WARNING | ios-duo.yml | SELF | SDK guard may fail 27.2 | DEFERRED | measured false (27.0 / 27.2) |
| 12 | 4 | WARNING | DuoTabsUITests.swift | BRANCH | exact-minX column check | FIXED | 3583e32a19 |
| 13 | 4 | WARNING | DuoTabsUITests.swift | BRANCH | toolbar button as tab | FIXED then REVERTED | 6a56afc007 |
| 14 | 5 | WARNING | ios-duo.yml | BRANCH | runs on most iPhone PRs | FIXED | 8ee8be471e |
| 15 | 5 | WARNING | DuoTabsUITests.swift | BRANCH | control never read | FIXED | 8ee8be471e |
| 16 | 6 | WARNING | ios-duo.yml | SELF | label run cancels real run | FIXED | 8b91b74430 |
| 17 | 6 | WARNING | ios-duo.yml | BRANCH | workflow-token label caveat | FIXED | 8b91b74430 |
| 18 | 7 | WARNING | ios-duo.yml | BRANCH | BoardClient.swift path | FIXED | 128a0e3aea |
| 19 | 8 | WARNING | DuoTabsUITests.swift | SELF | inverted failure message | FIXED | a6baf17223 |
| 20 | 8 | WARNING | ios-duo.yml | SELF | skipped line from other labels | FIXED | a6baf17223 |
| 21 | CI | BLOCKER | DuoTabsUITests.swift | SELF | no tab found on 27.2 (toolbar exclusion) | FIXED | 6a56afc007 |
| 22 | 9 | WARNING | DuoTabsUITests.swift | SELF | fixed lookup unproven | FIXED | run 51086710684 |
| 23 | 9 | WARNING | duotabs-11677.md | BRANCH | runs vs commits | FIXED | dcb5d113ce |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations, not taken)
- [NIT] DuoTabsUITests.swift - `where_` could be named frameText (iterations 2, 5, 6, 8)
- [NIT] ui-not-on-ci.txt - its header says "no CI job runs"; this class runs in ios-duo.yml (iterations 3, 7)
- [NIT] DuoTabsUITests.swift - the box query could prefer text fields over the placeholder (iteration 3)
- [NIT] DuoTabsUITests.swift - the control's tab-left-of-rows check is weak on a 386-point window; the tab-bar count and spread are what separate the layouts (iteration 9)
- [NIT] ios-duo.yml - the pass count matches only serial xcodebuild output; it fails safe if parallel testing is turned on (iteration 9)

### Strengths (across all iterations)
- The verdict cannot pass vacuously: exact pass count, a per-arm marker line, rc kept under bash -e (every iteration)
- The 27.0 arm is a real control asserting the opposite layout, and CI showed the two arms disagreeing when the lookup broke (iterations 5, 9)
- Security: pull_request only, own repo, ui-ready, contents read, no credentials persisted, sample data only (every iteration)
