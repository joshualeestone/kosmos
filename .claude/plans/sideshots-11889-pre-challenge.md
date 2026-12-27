---
pre_challenge: true
method: challenge-loop
branch: sideshots-11889
diff_hash: bba7f7112fb2f54dab83f7bb3b66f9b0b03bcbb14fec9f1d23571e42408db39a
validation: passed
subdir_audit: passed
timestamp: 2026-12-27T19:35:48Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes. Iteration 3 returned NITs only.
**Total findings:** 4 actionable (0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs), plus NITs
**Fixed:** 4 | **Deferred:** 0 | **Asked (awaiting user):** 0

Initial validation (6.0) on bced64e61a: 535 tests, 0 failed. Final validation (6j) on 28ee5a7bfc, the head this proof covers: 624 tests, 0 failed, VAL_EXIT=0, AUDIT_EXIT=0. Base is origin/main 14ea7faa2e.

Swift checks run on this Mac (the iPhone UI tests themselves run only on CI's hosted Macs):
- every file in ios/KosmosUITests type-checked together against the iPhoneSimulator 27.0 SDK's XCTest, compile only, no simulator: rc 0 on 28ee5a7bfc; control, a file with a type error, exits 1;
- the node tests on the class tally and the design-shot export: 20 tests, 0 failed.

**Rebuilt on main 7d52a6bcff (2026-12-27):** after #11897 split the UI jobs into thirds, the reviewed change was re-applied as one commit on current main. The Swift diff is identical line for line to the reviewed history (backup tag backup/sideshots-11889 at 9402e364c5). Changed by the rebuild only: the DesignShotsUITests count in ios/tools/ui-sample.sh (main 27 + this branch's 1 = 28) and its comment line, merged beside the lines other PRs added, and the plan naming the uikit 1/3 job. Validation on 64e962aebc: 625 tests, 0 failed, VAL_EXIT=0, AUDIT_EXIT=0; every UI test file type-checked against the iPhoneSimulator 27.0 SDK, rc 0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:102: only `s.image` was judged, not the exported PNG bytes where the broken pictures were broken --> FIXED (1e57ec7791, the PNG is decoded again and judged too)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:62: nothing showed `notTheScreen` could return a reason, so a green run could not tell a working check from one that never fires --> FIXED (1e57ec7791, `testNotTheScreenCanSayNo` with a clean-picture control; tally 21 to 22)
- [NIT] "every picture" overstated (some shots attach directly) --> FIXED (1e57ec7791)
- [NIT] the header's "above any keyboard" on side shots --> FIXED (1e57ec7791, measured: the pad starts at 226 of 390 pt)
- [NIT] a missing window failed instead of skipping --> FIXED (1e57ec7791)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] .claude/plans/sideshots-11889.md:21: `swiftc -parse` does not type-check, and the nested optional expression in keep() was unverified --> FIXED (28ee5a7bfc, the whole UI test folder type-checked with a failing control; the expression flattened into plain steps)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift:104: the comment claimed the PNG decode applies its orientation tag, which nothing shows --> FIXED (28ee5a7bfc, the wording says it is not shown; the column arm of the band check, which catches untagged pixels, is now armed in the control)
- [NIT] the column arm unexercised --> FIXED (28ee5a7bfc)
- [NIT] the shape check on every upright shot is a behaviour change --> FIXED (28ee5a7bfc, named in the plan)
- [NIT] the kept capture inferred from the count of failures --> FIXED (28ee5a7bfc, recorded)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | DesignShotsUITests.swift:102 | BRANCH | exported PNG not judged | FIXED | 1e57ec7791 |
| 2 | 1 | WARNING | DesignShotsUITests.swift:62 | BRANCH | no control that the check fires | FIXED | 1e57ec7791 |
| 3 | 2 | WARNING | sideshots-11889.md:21 | BRANCH | parsed, not type-checked | FIXED | 28ee5a7bfc |
| 4 | 2 | WARNING | DesignShotsUITests.swift:104 | SELF | comment claimed the decode applies the tag | FIXED | 28ee5a7bfc |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] no check covers brightness() on an orientation-tagged picture; the hosted run's side shots are the first real reading (iteration 3)
- [NIT] `CGContext(data: &px, ...)` keeps a temporary pointer past the init, a pattern the old brightness() already had; withUnsafeMutableBytes would be strictly correct (iteration 3)
- [NIT] keep()'s `side:` means "judge light or dark" while the test's local `side` means "on its side"; easy to misread (iteration 3)
- [NIT] the plan's "more than a fifth ... must not be solid black" reads as a different rule from the code's "refused when more than a fifth are" (iteration 3)

### Strengths (across all iterations)
- A broken capture now fails the test by name with both reasons, and is attached under a name the design-shot export leaves out
- `testNotTheScreenCanSayNo` shows every refusal can fire, with a clean dark-ground picture as the control
- Upright pictures take the same brightness path as before; side shots are judged as a viewer sees them
- The black-band check is limited to turned shots, so a photo viewer's real black cannot fail it
- The plan names its weakest premise: that the whole screen's screenshot is right on its side, which only a hosted run can show
