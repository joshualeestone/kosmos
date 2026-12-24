---
pre_challenge: true
method: challenge-loop
branch: roomfold-11791
diff_hash: d4cd845fbc8d73086e6c891ac139390ac4ca71801b0d8d56e8442d9f6a675395
validation: passed
subdir_audit: passed
timestamp: 2026-12-24T17:52:10Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

This is a re-run. The first loop (8 rounds, stopped at the operator's review cap of 8, converged: false) reviewed a test that read the tall post's words width. The hosted phone run 51626318189 then showed that design could not read anything on the UIKit room list (a post is one accessibility element filling its row), so the test was reworked to measure the post's height, and this loop reviewed the rework from scratch.

**Iterations:** 6
**Converged:** Yes. Iteration 6 raised no BLOCKER, WARNING or CONVENTION.
**Total findings (this loop):** 1 BLOCKER, 9 WARNINGs, 0 CONVENTIONs, 13 NITs
**Fixed:** all BLOCKERs and WARNINGs | **Deferred:** 0 | **Asked (awaiting user):** 0

The change: the Duo room fold test in DuoPanesUITests.swift, a Debug-only sample value (KOSMOS_SAMPLE_ROOM_TALL=last in ProjectsView's sampleLongRoom; =1 unchanged), ios-duo.yml's count 10 to 11, its paths (TextBox.swift) and comments, ui-not-on-ci.txt's DuoPanes line, and the plan. Each round's fix was built with build-for-testing (generic simulator destination, no boot) and validated with the repo's pre-PR sequence; the final validation ran on the last commit, f7f76f8fa4.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] ios/KosmosUITests/DuoPanesUITests.swift - unfolded-again check cannot see a stale wide width (the narrow row squeezes the bubble) --> FIXED (4311cca0cd, reworded as what it can see)
- [WARNING] DuoPanesUITests.swift - the 400 pt CONTROL sits just under the sideways window height --> FIXED (4311cca0cd, floor max(500, 1.25 x window height))
- [WARNING] DuoPanesUITests.swift - plain .frame reads fail on a recycled cell --> FIXED (4311cca0cd, snapshot reads)
- [NIT] guard the list read; slow drags; fold waits as the project page's; estimate figures --> applied (4311cca0cd)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0
- [WARNING] DuoPanesUITests.swift - a drag after the fold re-lays out the cells and could put right the lag --> FIXED (48adbccc3a, drags only before the fold)
- [NIT] .github/workflows/ios-duo.yml - TextBox.swift not in paths, RoomView.swift not named --> FIXED (48adbccc3a)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1
- [WARNING] DuoPanesUITests.swift - any drag pins the list to the tall post's top, so the folded post leaves the screen every dragged run --> FIXED (b7955bb0cb, no drag at all)
- [NIT] a green cannot tell a width update from a rebuilt list --> recorded in the plan (b7955bb0cb)
- [NIT] size figures are estimates --> marked (b7955bb0cb)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 0 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** 0
- [BLOCKER] DuoPanesUITests.swift - with three short posts under it, the tall post is off a sideways phone's narrow room strip at the newest post, so every run fails the first CONTROL --> FIXED (f961414f50, KOSMOS_SAMPLE_ROOM_TALL=last makes the newest post the tall one)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2
- [WARNING] DuoPanesUITests.swift - the unfolded-again check cannot fail with its own message (a wide row is filtered out first) --> FIXED (f7f76f8fa4, labelled a CONTROL)
- [WARNING] DuoPanesUITests.swift - that comment claimed the row's height; the reading is the post's own --> FIXED (f7f76f8fa4)
- [NIT] first CONTROL message; note's list read by snapshot; estimate without a name line; ui-not-on-ci.txt line --> applied (f7f76f8fa4)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | DuoPanesUITests.swift | BRANCH | unfold check cannot see stale wide width | FIXED | 4311cca0cd |
| 2 | 1 | WARNING | DuoPanesUITests.swift | BRANCH | 400 pt control under window height | FIXED | 4311cca0cd |
| 3 | 1 | WARNING | DuoPanesUITests.swift | BRANCH | frame read fails on recycled cell | FIXED | 4311cca0cd |
| 4 | 2 | WARNING | DuoPanesUITests.swift | BRANCH | drag after fold could mask the lag | FIXED | 48adbccc3a |
| 5 | 3 | WARNING | DuoPanesUITests.swift | SELF | a drag makes the folded reading impossible | FIXED | b7955bb0cb |
| 6 | 4 | BLOCKER | DuoPanesUITests.swift | BRANCH | tall post off the sideways room strip | FIXED | f961414f50 |
| 7 | 5 | WARNING | DuoPanesUITests.swift | SELF | unfold check message cannot fire | FIXED | f7f76f8fa4 |
| 8 | 5 | WARNING | DuoPanesUITests.swift | SELF | comment claimed row height | FIXED | f7f76f8fa4 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- Iteration 6: the folded estimate reads 700 in the test and 740 in the plan (both estimates; the run measures it).
- Iteration 6: n counts matches inside the pane, not all matches.
- Iteration 6: the folded check's message says "as tall as unfolded" where it checks "not under 0.8 of unfolded".
- Iteration 6: the plan does not name the TextBox.swift path addition.

### Strengths (across all iterations)
- Height is a sound proxy: a bubble left on the narrow width after the fold keeps its two-line wrap, so the folded check fails; a correct one is about half as tall (estimated ratio 0.53 to 0.55 against 0.8).
- The floor above the window's height turns a missing, recycled or clipped frame into a named CONTROL, never a false fold result.
- No drag anywhere, so the test does nothing between the fold and the read that could re-lay out the cells.
- The new sample value is Debug only and leaves =1 as RoomQuickSends uses it.
- want=11 matches the 11 test methods; the pin test derives it from the file; no em dashes.
