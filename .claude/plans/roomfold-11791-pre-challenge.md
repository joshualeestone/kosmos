---
pre_challenge: true
method: challenge-loop
branch: roomfold-11791
diff_hash: bc77f2f83de33a83b5de8deb85a6b1429b8896731bcc62b887a17eda380a3cdd
validation: passed
subdir_audit: passed
timestamp: 2026-12-24T16:35:20Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the operator's standing review-loop cap of 8 (only an open BLOCKER earns round 9). Round 8 raised one WARNING and no BLOCKER; the WARNING was fixed in 3b1653cf9a and not re-reviewed.
**Total findings:** 3 BLOCKERs, 14 WARNINGs, 2 CONVENTIONs, 17 NITs (approximate NIT count)
**Fixed:** all BLOCKERs, WARNINGs and CONVENTIONs | **Deferred:** 0 | **Asked (awaiting user):** 0

The change is test-only: a new Duo UI test (DuoPanesUITests.swift), the ios-duo workflow's expected count 10 to 11 and its comments, and the plan. No app code changed. Every round's fix was compiled with build-for-testing (generic simulator destination, no boot) and validated with the repo's pre-PR sequence.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [BLOCKER] ios/KosmosUITests/DuoPanesUITests.swift - app.textBoxes.matching does not compile --> FIXED (64c74eb129)
- [WARNING] DuoPanesUITests.swift - unfolded share check could measure short posts --> FIXED (64c74eb129)
- [WARNING] DuoPanesUITests.swift - BEGINSWITH fails on the combined row label --> FIXED (64c74eb129)
- [NIT] use atLeft; beside control weaker; shot before checks

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] DuoPanesUITests.swift - tall post may be off screen --> FIXED (65e84c83b0, drag reveal)
- [WARNING] DuoPanesUITests.swift - no folded words-found control --> FIXED (65e84c83b0)
- [NIT] workflow comment test count; plan wording

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1
- [BLOCKER] DuoPanesUITests.swift - smallest match can be the whole row --> FIXED (102f590183, row-and-words rule)
- [WARNING] DuoPanesUITests.swift - folded control landed in the chat's test --> FIXED (102f590183)
- [WARNING] DuoPanesUITests.swift - 0.6 control cannot tell row from words --> FIXED (102f590183)
- [NIT] normalized drag offsets; workflow coverage comment; plan wording

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** 0
- [BLOCKER] DuoPanesUITests.swift - KOSMOS_SAMPLE_ROOMLIST unset, so the old SwiftUI room list was tested --> FIXED (c5e61f6c76, set and asserted room-list-uikit)
- [WARNING] DuoPanesUITests.swift - unfolded-again share bound cannot fail --> FIXED (c5e61f6c76)
- [WARNING] DuoPanesUITests.swift - a row-only runner reads 0 every time --> FIXED (c5e61f6c76)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 1 NIT
**Self-generated:** 2
- [WARNING] DuoPanesUITests.swift - lone-frame rule measured from the bar passes a row when folded --> FIXED (6b59f85238)
- [WARNING] DuoPanesUITests.swift - unfolded-again comparison cannot fail for the sample --> FIXED (6b59f85238, removed)
- [WARNING] DuoPanesUITests.swift - 0.6 control has almost no margin --> FIXED (6b59f85238, 0.45)
- [CONVENTION] .claude/plans/roomfold-11791.md - plan did not describe the lone-frame rule --> FIXED (6b59f85238)
- [NIT] unfolded share bound cannot fail --> removed (6b59f85238)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1
- [WARNING] DuoPanesUITests.swift - lone-row rejection depends on unmeasured safe-area layout --> FIXED (c19ae1df17, frame positions printed; plan gate before a run counts)
- [NIT] ios-duo.yml comment wrap --> FIXED (c19ae1df17)
- [NIT] reveal only drags one way (red control, never false green)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION (plan), 4 NITs
**Self-generated:** 2
- [WARNING] DuoPanesUITests.swift - single-frame branch can still false-green folded --> FIXED (73cc5c27b8, branch removed; only row-and-words reads count)
- [WARNING] DuoPanesUITests.swift - UI-NOTE does not print frame count --> FIXED (73cc5c27b8)
- [NIT] name promises more than the unfold half checks --> comment added (73cc5c27b8)
- [NIT] unfolded-again list frame not printed --> FIXED (73cc5c27b8)
- [NIT] plan line reference; plan wrap claim unmeasured --> FIXED (73cc5c27b8)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] DuoPanesUITests.swift - folded +20 check depends on wrap geometry --> FIXED (3b1653cf9a, added folded > 0.78 of the unfolded pane, the most a stale-width post can draw)
- [NIT] unfolded reading printed only after the fold --> FIXED (3b1653cf9a)
- [NIT] reveal drags a visible one-frame post away (red control, never false green)
- [NIT] plan red path: RoomView holds no width today --> FIXED (3b1653cf9a)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | DuoPanesUITests.swift | BRANCH | textBoxes call does not compile | FIXED | 64c74eb129 |
| 2 | 1 | WARNING | DuoPanesUITests.swift | BRANCH | share check measured short posts | FIXED | 64c74eb129 |
| 3 | 1 | WARNING | DuoPanesUITests.swift | BRANCH | BEGINSWITH misses combined label | FIXED | 64c74eb129 |
| 4 | 2 | WARNING | DuoPanesUITests.swift | BRANCH | tall post off screen | FIXED | 65e84c83b0 |
| 5 | 2 | WARNING | DuoPanesUITests.swift | BRANCH | no folded words-found control | FIXED | 65e84c83b0 |
| 6 | 3 | BLOCKER | DuoPanesUITests.swift | BRANCH | smallest match can be the row | FIXED | 102f590183 |
| 7 | 3 | WARNING | DuoPanesUITests.swift | SELF | control landed in chat test | FIXED | 102f590183 |
| 8 | 3 | WARNING | DuoPanesUITests.swift | BRANCH | 0.6 control row vs words | FIXED | 102f590183 |
| 9 | 4 | BLOCKER | DuoPanesUITests.swift | BRANCH | old SwiftUI room list tested | FIXED | c5e61f6c76 |
| 10 | 4 | WARNING | DuoPanesUITests.swift | BRANCH | unfolded-again bound vacuous | FIXED | c5e61f6c76 |
| 11 | 4 | WARNING | DuoPanesUITests.swift | BRANCH | row-only runner reads 0 | FIXED | c5e61f6c76 |
| 12 | 5 | WARNING | DuoPanesUITests.swift | SELF | lone-frame rule false green folded | FIXED | 6b59f85238 |
| 13 | 5 | WARNING | DuoPanesUITests.swift | SELF | unfolded-again comparison vacuous | FIXED | 6b59f85238 |
| 14 | 5 | WARNING | DuoPanesUITests.swift | BRANCH | 0.6 control margin | FIXED | 6b59f85238 |
| 15 | 5 | CONVENTION | roomfold-11791.md | BRANCH | plan missing lone-frame rule | FIXED | 6b59f85238 |
| 16 | 6 | WARNING | DuoPanesUITests.swift | SELF | lone-row rejection unmeasured | FIXED | c19ae1df17 |
| 17 | 7 | WARNING | DuoPanesUITests.swift | SELF | single-frame branch false green | FIXED | 73cc5c27b8 |
| 18 | 7 | WARNING | DuoPanesUITests.swift | SELF | UI-NOTE lacks frame count | FIXED | 73cc5c27b8 |
| 19 | 8 | WARNING | DuoPanesUITests.swift | BRANCH | +20 check depends on wrap | FIXED | 3b1653cf9a |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- reveal() only drags toward older posts; a one-frame read of a visible post can be dragged away. Ends in a red CONTROL, never a false green (iterations 6 and 8).
- Remaining NITs were applied in the iteration that raised them.

### Strengths (across all iterations)
- The test asserts room-list-uikit, so it cannot pass on the old SwiftUI list (iterations 4 to 8).
- A reading counts only when the row and its words come back together; anything else fails a named CONTROL, never the fold check (iterations 7, 8).
- The folded check has two arms, +20 over unfolded and above the stale-width ceiling (0.78 of the unfolded pane), so it does not depend on how lines wrap (iteration 8).
- Screenshots and UI-NOTE lines come before each check, so a red run keeps its evidence; UI-NOTE prints width, start, frame count and list frame per state.
- want=11 matches the 11 test methods; ios.ui-classes-on-ci-9815.test.js derives the count from the Swift file. The chat's fold test is unchanged.
