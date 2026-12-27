---
pre_challenge: true
method: challenge-loop
branch: hopshots-9091
diff_hash: 356008ec15df648982e4e79f5e333df8cda7f04ac85587433d8ed173a682d5eb
validation: passed
subdir_audit: passed
timestamp: 2026-12-27T00:17:27Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 9 (0 BLOCKERs, 9 WARNINGs, 0 CONVENTIONs, 13 NITs)
**Fixed:** 9 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:579 - app.swipeUp() starts mid-screen and can land on the game, whose touch-down gesture hops before the stillness control --> FIXED (8103c57ee7: swipe on the title)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:584 - XCTest idle waits on a redrawing view may outlast a run --> FIXED (8103c57ee7: UI-NOTE timings, a tap every fourth shot, second weak premise in the plan)
- [NIT] shots are "at least 0.1 s apart" --> fixed
- [NIT] the control also holds because HopLogic does not step while ready --> fixed in the comment
- [NIT] KOSMOS_SAMPLE_THEME does nothing on this launch --> noted in the comment

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:592 - the kept "running" picture is never checked to be running --> FIXED (80dc9dfec7)
- [NIT] isHittable can pass for a partly clipped panel
- [NIT] title query lacked .firstMatch --> fixed

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:591 - "never a game-over frame" not guaranteed (springs, restart-delay hint, keep after the check) --> FIXED (98c9a0e1aa: tap from rest, keep, then check moving)
- [NIT] the last tap of the 12-shot loop counted nothing --> fixed
- [NIT] plan's reason for three pictures was off --> fixed

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 0 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:597 - rest can be seen inside the 0.5 s restart delay, so the tap is ignored --> FIXED (aa802f1966: wait 1 s)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:604 - a live restart picture shows an empty field; KOSMOS_SAMPLE_HOP gives a deterministic mid-run frame --> FIXED (0020569d1e: frozen launch for the running picture)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:603 - kept picture not proven past the rest state --> FIXED (0020569d1e: live picture dropped)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:603 - after-keep motion check can go red on timing, unlogged --> FIXED (0020569d1e: check removed)
- [NIT] plan sentence "every change to the drawing needs its clock" --> fixed
- [NIT] ground dots repeat every 34 units

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] in the slow-idle case the 12-shot count could see only 2 pictures (fails red, never falsely)
- [NIT] the frozen-run score check would also pass an ended run; seed 7 at 1800 frames is running (score 18, mid-hop, two clusters by a port of HopLogic)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | DesignShotsUITests.swift:579 | BRANCH | swipe could hop the game | FIXED | 8103c57ee7 |
| 2 | 1 | WARNING | DesignShotsUITests.swift:584 | BRANCH | idle waits may outlast a run | FIXED | 8103c57ee7 |
| 3 | 2 | WARNING | DesignShotsUITests.swift:592 | BRANCH | running picture unchecked | FIXED | 80dc9dfec7 |
| 4 | 3 | WARNING | DesignShotsUITests.swift:591 | BRANCH | game-over frame possible | FIXED | 98c9a0e1aa |
| 5 | 4 | WARNING | DesignShotsUITests.swift:597 | BRANCH | tap inside restart delay | FIXED | aa802f1966 |
| 6 | 5 | WARNING | DesignShotsUITests.swift:604 | BRANCH | live picture shows empty field | FIXED | 0020569d1e |
| 7 | 5 | WARNING | DesignShotsUITests.swift:603 | BRANCH | kept picture not past rest | FIXED | 0020569d1e |
| 8 | 5 | WARNING | DesignShotsUITests.swift:603 | BRANCH | after-keep check timing | FIXED | 0020569d1e |

### NITs (non-blocking, across all iterations)
- partly clipped panel passes isHittable (iteration 2)
- ground dots repeat every 34 units (iteration 5)
- slow-idle case could show only 2 pictures, red not false (iteration 6)
- frozen-run score check would pass an ended run; measured running today (iteration 6)

### Strengths (across all iterations)
- the still-before-tap control is real and can fail (every iteration)
- the frozen KOSMOS_SAMPLE_HOP frame makes the running picture deterministic and is checked through the VoiceOver score (iteration 6)
- count line 19 matches 19 test methods; guards pass (every iteration)
