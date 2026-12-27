---
pre_challenge: true
method: challenge-loop
branch: duodark-11770
diff_hash: bba0282bcfb9b447eba2051784ef8a4d59197eca28fab422fb94bed352fbb435
validation: passed
subdir_audit: passed
timestamp: 2026-12-27T12:33:01Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 0 BLOCKERs, 9 WARNINGs, 0 CONVENTIONs, 17 NITs
**Fixed:** 9 (plus 6 NITs) | **Deferred:** 0 | **Asked (awaiting user):** 0

After convergence the branch was squashed onto its merge-base and rebased onto origin/main 588638ff73; main had not touched the four changed files, and their content is identical to the reviewed head f5968b17e1.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] DuoPanesUITests.swift:579 - dark checked once, before the fold; the folded pictures unchecked --> FIXED (checked at all three, 0126b00d08)
- [WARNING] DuoPanesUITests.swift:579 - brightness read on app.screenshot(), not the kept full-screen picture --> FIXED (0126b00d08)
- [WARNING] DuoPanesUITests.swift:596 - "top half" crop on a sideways screen --> FIXED (whole picture, 0126b00d08)
- [WARNING] ios-duo.yml:165 - 25-minute limit with a 14th test --> FIXED (measured 14 min on run 52098492749, recorded in the plan)
- [NIT] listRow copied from DuoFoldUITests --> fixed (moved into DuoPanesCase)
- [NIT] guard/XCTFail shape --> no change

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] DuoPanesUITests.swift:597 - whole-screen mean includes the keyboard --> FIXED (read the chat's navigation bar, 49326c2f92)
- [WARNING] DuoPanesUITests.swift:599 - assertion before the attachment, so a red loses the picture --> FIXED (attach first, 49326c2f92)
- [NIT] plan's wait estimate low --> fixed (3.5 minutes)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] DuoPanesUITests.swift:597 - the bar reading has no light-side control --> FIXED (the light test reads the same bar, 8ee7f479df)
- [NIT] darkShot repeats shot(); workflow header omits the dark check --> fixed

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above
- [WARNING] DuoPanesUITests.swift:605 - a sideways element shot is unproven --> FIXED in part: the light control now measures it on CI; the plan says it is measured there, not assumed
- [WARNING] DuoPanesUITests.swift:141 - light reads mid-test stop later checks; light theme not pinned --> FIXED (judged at the end, KOSMOS_SAMPLE_THEME=light, f5968b17e1)
- [NIT] read before beside(); "the test above"; plan wording --> fixed

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | DuoPanesUITests.swift:579 | BRANCH | folded pictures not checked dark | FIXED | 0126b00d08 |
| 2 | 1 | WARNING | DuoPanesUITests.swift:579 | BRANCH | read a different picture from the kept one | FIXED | 0126b00d08 |
| 3 | 1 | WARNING | DuoPanesUITests.swift:596 | BRANCH | top-half crop sideways | FIXED | 0126b00d08 |
| 4 | 1 | WARNING | ios-duo.yml:165 | BRANCH | step time limit | FIXED | measured, plan |
| 5 | 2 | WARNING | DuoPanesUITests.swift:597 | SELF | keyboard in the mean | FIXED | 49326c2f92 |
| 6 | 2 | WARNING | DuoPanesUITests.swift:599 | BRANCH | attach after the assertion | FIXED | 49326c2f92 |
| 7 | 3 | WARNING | DuoPanesUITests.swift:597 | SELF | no light-side control | FIXED | 8ee7f479df |
| 8 | 4 | WARNING | DuoPanesUITests.swift:605 | SELF | sideways element shot unproven | FIXED | control measures it on CI |
| 9 | 4 | WARNING | DuoPanesUITests.swift:141 | SELF | light reads stop checks; theme unpinned | FIXED | f5968b17e1 |

### NITs (non-blocking, left as they are)
- [NIT] DuoPanesUITests.swift:580 - "the light one" mirrors only the fold half; the light #11766 check is DuoFoldUITests' (iteration 5)
- [NIT] DuoPanesUITests.swift:605 - the stated keyboard reason is doubtful; the bar choice stands (iteration 5)
- [NIT] brightness is the third copy of the helper (iterations 3, 4, 5)
- [NIT] CGContext(data: &px) pointer lifetime, as in four other files (iteration 5)
- [NIT] the light control is judged only if the rest of the light test passes; that run is red anyway (iteration 5)

### Strengths (across all iterations)
- The #11766 check has a positive control (Cleo's 3) and a settling read (stays), so a mid-transition sample cannot pass it (iterations 1 to 5)
- The dark theme reaches this launch path and survives a fold: DuoSample.set changes only size-class overrides (iterations 1, 2, 3, 5)
- Each picture is kept before its check, and want=14 matches the 14 tests, guarded by ios.ui-classes-on-ci-9815 (iterations 2 to 5)
