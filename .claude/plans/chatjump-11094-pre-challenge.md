---
pre_challenge: true
method: challenge-loop
branch: chatjump-11094
diff_hash: 7592f4727b7e1c79b8702b8393aec925f93978bdbcb7fb41a201d12160d58743
validation: passed
subdir_audit: passed
timestamp: 2026-12-14T17:34:29Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 21 (0 BLOCKERs, 8 WARNINGs, 1 CONVENTION, 12 NITs), plus 1 synthetic final-validation BLOCKER
**Fixed:** 10 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html holdReader: wrote scrollTop on every picture load, also for pictures that cannot move the reader --> FIXED (435ac29612): writes only when the held message is off its place by 1 px or more. (A first try, filtering to pictures above the held row, failed the reply arm: the held row moved 1,029 px with only a picture below it loading; measured and dropped.)
- [WARNING] web/index.html scroll listener: a repaint reading the place before the scroll event left the floor lost the place --> FIXED (435ac29612): re-read when off the floor with no place read
- [WARNING] room box untested --> FIXED (435ac29612) by a unit test; the accompanying scope text was wrong (see iteration 3)
- [CONVENTION] .claude/plans/chatjump-11094.md did not describe the re-read after repaint or the __markedTop skip --> FIXED (435ac29612)
- [NIT] figures differed across files (2,058 vs 2,060) --> fixed
- [NIT] check comment named M30, code used M31 --> fixed
- [NIT] redundant nested ternary in the check --> fixed
- [NIT] over-long comment line --> fixed

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html holdReader: a load arriving between a reader's scroll and its scroll event put the old place back over the scroll --> FIXED (ec9e64c019): re-read instead when the box moved since the hold last read or put it
- [WARNING] web/index.html readerAnchor: one getBoundingClientRect per row per scroll; empty querySelectorAll work in a box with no rows --> FIXED (ec9e64c019): one rect read via a shared offset, early return with no rows
- [NIT] nothing asserted the repaint call sites re-read the place --> fixed (unit arm, mutant caught)
- [NIT] comment wrapping
- [NIT] readerAnchor fallback wording

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the room scope comment, written in iteration 1)
- [WARNING] web/index.html holdFloorOnResize comment and plan: said the room finds no place; pjRoomRow stamps data-mid (#3743), so the room is held, untested --> FIXED (a587294a7c): comment and plan corrected; room arms added to the browser check (origin/main: post moved 178 px to 3,631 px with anchoring off; branch: held)
- [WARNING] web.picture-hold-11094.test.js: the tall-message fallback was untested --> FIXED (a587294a7c): unit arm, mutant caught
- [NIT] threadAnchor fallback compares offsetTop with scrollTop across frames (pre-existing in threadAnchor)
- [NIT] paintThreadInto order unasserted --> fixed
- [NIT] picIn argument unused --> fixed (renamed pic)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** -- no new actionable findings.

#### Final validation (6j)
- [BLOCKER] final-validation: tools.browser-checks-wired.test.js #1387, the new check was run by nothing --> FIXED (61aeeb4dcb): added to docs/browser-checks/gated.txt; validation then PASSED (4,826 pass, 582 files, hash 7592f4727b7e)
- Browser checks: all 27 thread checks (every check whose surface names d-dmthread or pj-room) pass on a587294a7c; 61aeeb4dcb adds only the gated.txt line.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html holdReader | BRANCH | wrote on every picture load | FIXED | 435ac29612 |
| 2 | 1 | WARNING | web/index.html scroll listener | BRANCH | repaint-before-scroll lost the place | FIXED | 435ac29612 |
| 3 | 1 | WARNING | room box | BRANCH | untested | FIXED | 435ac29612, a587294a7c |
| 4 | 1 | CONVENTION | .claude/plans/chatjump-11094.md | BRANCH | plan stale | FIXED | 435ac29612 |
| 5 | 2 | WARNING | web/index.html holdReader | BRANCH | mid-scroll load pulled reader back | FIXED | ec9e64c019 |
| 6 | 2 | WARNING | web/index.html readerAnchor | BRANCH | per-row rect reads per scroll | FIXED | ec9e64c019 |
| 7 | 3 | WARNING | web/index.html holdFloorOnResize comment | SELF | false room claim | FIXED | a587294a7c |
| 8 | 3 | WARNING | web.picture-hold-11094.test.js | BRANCH | tall fallback untested | FIXED | a587294a7c |
| 9 | 6j | BLOCKER | tools.browser-checks-wired.test.js | BRANCH | new check not wired | FIXED | 61aeeb4dcb |

### NITs (non-blocking, across all iterations)
- threadAnchor's fallback compares offsetTop and scrollTop across frames when the rows' offsetParent is not the box (pre-existing, iteration 3)
- the stub box never exercises threadRowWordsTop's words branch; the browser check does (iteration 4)
- readerAnchor runs threadRowWordsTop on every marking scroll; fine at thread sizes seen (iteration 4)
- the scroll-listener comment's "the hold's own restore" also covers setThread's restore (iteration 4)

### Strengths (across all iterations)
- Writes scrollTop only when the held message moved, so it never fights the engine's anchoring or a trackpad's momentum
- Each rule has its own unit arm, each caught by a mutant (no hold, no write guard, no floor re-read, no mid-scroll re-read, no re-read after paintThreadInto, no tall fallback)
- The browser check runs anchoring off and on, in the direct conversation and a project room, with controls that the pictures loaded late and grew by more than a screen, and fails on origin/main
