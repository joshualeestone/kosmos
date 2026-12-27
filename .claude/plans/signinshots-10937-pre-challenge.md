---
pre_challenge: true
method: challenge-loop
branch: signinshots-10937
diff_hash: 669eba672a06b3e171ab254c882fa4e5c9ee42e63966de74826cb5d6c2faf272
validation: passed
subdir_audit: passed
timestamp: 2026-12-27T00:46:47Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes. Iteration 7 returned NITs only.
**Total findings:** 10 actionable (0 BLOCKERs, 10 WARNINGs, 0 CONVENTIONs), plus NITs
**Fixed:** 10 | **Deferred:** 0 | **Asked (awaiting user):** 0

Final validation (6j) on bc2c572447: 640 tests, 0 failed, VAL_EXIT=0, AUDIT_EXIT=0. origin/main has no commits past the base.

**Rebase (12-26 18:44, Baron's turn order):** the branch conflicted with #11868 in every commit (the same two lines), so the reviewed change (6d0ab9b7a8) was rebuilt on main 15a9cb1d6d as one commit, 2c4f2594c3. Its diff is identical to the reviewed one line for line except the DesignShotsUITests count, now 21 (main had 20). Validation on 2c4f2594c3: 640 tests, 0 failed, VAL_EXIT=0, AUDIT_EXIT=0. The commit refs in the ledger below are the reviewed branch's, kept on origin until this merges. Validation 2 recorded failed only because the worktree was edited while it ran (tests 640/0); validation 3 passed on the same fixes committed.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:574: defer does not run when XCTest ends a failed test, so the device could stay on its side --> FIXED (1328605f75, addTeardownBlock)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:595: assertions weaker than the claim (no Back bar bound, No code yet? unchecked) --> FIXED (1328605f75)
- [NIT] UI-NOTE prefix matched ui-flaky-count.sh's kosmos# pattern --> FIXED (1328605f75)
- [NIT] six launches in one test; landscape crop for brightness (raised again as WARNINGs later)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] DesignShotsUITests.swift:604: upright card pinned even where the step does not fit (a smaller CI iPhone), unlike TextSetupUITests --> FIXED (2f6ada7942, fit check)
- [WARNING] DesignShotsUITests.swift:576: the first failure ended the test and lost the later shots --> FIXED (2f6ada7942, continueAfterFailure = true)
- [NIT] .label in a failure message; no 1 pt slack; 17 pt cited to the wrong card --> FIXED (2f6ada7942)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above
- [WARNING] DesignShotsUITests.swift:579: nothing proves the large text took --> FIXED (f5ea017889, XCTAssertFalse(fits))
- [WARNING] DesignShotsUITests.swift:609: a missing title read as "does not fit" --> FIXED (f5ea017889, title.exists asserted)
- [NIT] teardown comment reason, "in the card" wording, plan overstatement --> FIXED (f5ea017889)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] DesignShotsUITests.swift:589: with continueAfterFailure, a missing code step or pad still kept a correctly named picture --> FIXED (ee9089434b, guard and skip)
- [NIT] side 6 pt gap not asserted; upright figure in the log is the frame's --> FIXED (ee9089434b)
- [NIT] unused fit on the side arm --> not changed (the title assertion still guards the screen)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] DesignShotsUITests.swift:585: upright shapes never checked the window is upright --> FIXED (b020a605ae, guard and skip)
- [NIT] portrait set only when it did not read upright; log note should name iOS 27 --> FIXED (b020a605ae)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] DesignShotsUITests.swift:599: a turn that did not happen still kept a "side" picture --> FIXED (bc2c572447, guard and skip)
- [WARNING] DesignShotsUITests.swift:643: brightness() crops the raw cgImage top half, which on a landscape picture may be half number pad --> FIXED (bc2c572447, side shots not judged; the same theme's upright shots are)
- [NIT] keep a plain picture of a skipped shape; check both buttons' gap; bind Sign in once --> FIXED (bc2c572447)
- [NIT] a later web view could reset the theme in a sign-in sample --> not changed (keep() turns that red; no web view is built on the sign-in branch)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | DesignShotsUITests.swift:574 | BRANCH | defer skipped on a failed test | FIXED | 1328605f75 |
| 2 | 1 | WARNING | DesignShotsUITests.swift:595 | BRANCH | assertions weaker than the claim | FIXED | 1328605f75 |
| 3 | 2 | WARNING | DesignShotsUITests.swift:604 | SELF | card pinned where the step does not fit | FIXED | 2f6ada7942 |
| 4 | 2 | WARNING | DesignShotsUITests.swift:576 | BRANCH | first failure lost later shots | FIXED | 2f6ada7942 |
| 5 | 3 | WARNING | DesignShotsUITests.swift:579 | SELF | large text not proven | FIXED | f5ea017889 |
| 6 | 3 | WARNING | DesignShotsUITests.swift:609 | SELF | missing title read as not fitting | FIXED | f5ea017889 |
| 7 | 4 | WARNING | DesignShotsUITests.swift:589 | SELF | picture kept of a missing step | FIXED | ee9089434b |
| 8 | 5 | WARNING | DesignShotsUITests.swift:585 | BRANCH | upright not checked | FIXED | b020a605ae |
| 9 | 6 | WARNING | DesignShotsUITests.swift:599 | SELF | side picture kept without a turn | FIXED | bc2c572447 |
| 10 | 6 | WARNING | DesignShotsUITests.swift:643 | BRANCH | landscape brightness crop | FIXED | bc2c572447 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] six launches share one test's 420 s allowance; splitting light and dark would give each its own (iterations 1, 2, 7)
- [NIT] a shape whose non-guard check failed still keeps its design shot; read the job result before posting the pictures (iteration 7)
- [NIT] the side arm computes fit without using it (iteration 4)
- [NIT] a web view built later in a sign-in sample could reset the theme; keep() would turn it red (iteration 6)

### Strengths (across all iterations)
- The ContentView change is Debug-only and narrow; no other sign-in UI test sets KOSMOS_SAMPLE_THEME
- Dark pictures are judged from their pixels, so a theme that did not reach the screen goes red
- The queries and the fit and large-text checks are the ones TextSetupUITests uses for the same step
- Orientation is set for every shape and restored in a teardown block; a skipped shape keeps a plain picture for diagnosis
