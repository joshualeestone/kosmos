---
pre_challenge: true
method: challenge-loop
branch: btnfill-11550
diff_hash: 69235c846eaecb19d24a5c21259ceb0cdc5acbbf8eb0c3fc04b68446c7e449e1
validation: local only (204 of 204 ios.*.test.js checks, and every other test file that reads a changed file, all on the code of 636a22c140; web.consolidated-980 first failed because it was run from another folder and passes 13 of 13 from the repo root; the changed Swift files parse); the full suite and the Swift build run on the PR's CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-19T23:55:41Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes
**Total findings:** 6 (0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 6 NITs)
**Fixed:** 0 | **Deferred:** 0 | **Asked (awaiting user):** 0

The branch was stacked on missedpill-10153 (PR #11546), which had its own review. The reviewer read only this branch's
commit on top of it. After #11546 merged, the branch was rebased onto main and this hash was taken again. The change is
the one reviewed: its git patch-id is the same before and after (15e3cddb9c9e07af). 208 of 208 ios.*.test.js checks pass
on the rebased code.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
**Converged** after one round, on one model: no new actionable findings.

### Controls on the node guard test (run by the author)
- unmodified copy: 2 of 2 pass
- the old invite sheet, and the old lock screen: both tests fail, naming the file
- the invite sheet with the label but no tint: the tint test fails
- Unlock with the tint but a white label: the label test fails

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| none | | | | | | | |

### NITs (non-blocking)
- [NIT] ios.main-buttons-11550.test.js:44 - the floor of 10 is today's exact count, so removing a button fails it (iteration 1)
- [NIT] ios.main-buttons-11550.test.js:26 - a prominent button that is not a Button or ShareLink would be read from the one above it; none exists today (iteration 1)
- [NIT] ios.main-buttons-11550.test.js:48 - the tint is looked for anywhere in LockView, not on the button (iteration 1)
- [NIT] ios/KosmosUITests/DesignShotsUITests.swift:364 - a fixed 1.5 s wait for the sheet to settle (iteration 1)
- [NIT] ios/KosmosUITests/DesignShotsUITests.swift:358 - no simulator run has yet shown that the ShareLink is found as a button by its label; CI's first run does (iteration 1)
- [NIT] ios/Kosmos/BoardClient.swift:2489 - the sample branch offers the step again if the computer changes; Debug samples only (iteration 1)

### Strengths
- No new colour: both buttons take the existing ink fill and card label (iteration 1)
- Nothing reaches a Release build but the two buttons' colours (iteration 1)
- The other eight main buttons were checked to get the tint from the tabs or their own view (iteration 1)
