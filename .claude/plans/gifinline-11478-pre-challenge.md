---
pre_challenge: true
method: challenge-loop
branch: gifinline-11478
diff_hash: 8104b9903951df2db1cfc349870be8b49c0a62f7c9a5190471600d2f318a5c3a
validation: passed
subdir_audit: passed
timestamp: 2026-12-23T22:11:17Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Ended under the standing 8-round rule (past 8 rounds with no BLOCKER open, list the warnings on the PR and ship). Round 8 found no BLOCKER; its WARNING and NITs are listed on the PR.
**Total findings:** 5 BLOCKERs, 22 WARNINGs, 1 CONVENTION, 30+ NITs
**Fixed:** 5 BLOCKERs, 20 WARNINGs, 1 CONVENTION | **Deferred:** 1 WARNING (round 7 total-memory cap, handled by a memory-warning release instead of a lower budget) | **Listed on PR:** 1 WARNING (round 8) | **Asked:** 0

Validation: pre-pr PASSED (77 test files and the gates), hash 8104b9903951. iOS LogicTests and the app build run in CI (no Swift builds on the fleet Mac).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 2 NITs
**Self-generated:** 0
- [BLOCKER] ios/Kosmos/BoardClient.swift loadThumbnail - thumbnails held a 192 px PNG of frame 0, so the inline GIF could never draw --> FIXED (fdc9c260)
- [WARNING] ios/Kosmos/ChatFiles.swift - decode memory unbounded --> FIXED (fdc9c260, gifDecodePlan)
- [WARNING] ios/Kosmos/ChatFiles.swift - a tall GIF overflows --> FIXED (fdc9c260, sizeThatFits)
- [WARNING] ios/Kosmos/ChatFiles.swift - decode not cancelled --> FIXED (fdc9c260)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 6 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0
- [WARNING] ChatFiles.swift - reused cells decode again and jump --> FIXED (a4e5837f, shared cache, room from header)
- [WARNING] BoardClient.swift - whole GIFs unbounded in thumbnails --> FIXED (a4e5837f, capped gifPictures)
- [WARNING] ChatFiles.swift - concurrent uncancelled decodes --> FIXED (a4e5837f, decoder actor)
- [WARNING] ChatFiles.swift - UIImage(data:) on a whole GIF on the main thread --> FIXED (a4e5837f, still kept separately)
- [WARNING] BoardLogic.swift - timing flattened past the slot cap --> FIXED (a4e5837f, proportional)
- [WARNING] LogicTests - loadThumbnail GIF path untested --> FIXED (a4e5837f)
- [CONVENTION] plan - 200-frame cap stale --> FIXED (a4e5837f)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 4 NITs
**Self-generated:** 1
- [BLOCKER] ChatFiles.swift decode - `first` declared twice --> FIXED (8eea8430)
- [WARNING] BoardClient.swift - memory warning collapses GIF cards on screen --> FIXED (8eea8430)
- [WARNING] ChatFiles.swift - frames written on every card --> FIXED (8eea8430)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 4 NITs
**Self-generated:** 1
- [WARNING] ChatFiles.swift - frames held in @State off screen --> FIXED (9b70934c, onDisappear)
- [WARNING] BoardClient.swift - eviction removes the shape --> FIXED (9b70934c, gifShapes)
- [WARNING] BoardLogic.swift - 3 MB cap below the computer's 5 MB --> FIXED (9b70934c)
- [WARNING] ChatFiles.swift - drawing half untested --> listed (no sample GIF path; carried to the PR)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 7 NITs
**Self-generated:** 1
- [WARNING] BoardLogic.swift gifFrameSeconds - 32-bit float 20 ms read as under 20 ms --> FIXED (e6500ab9)
- [WARNING] BoardClient.swift - eviction by load order, not use --> FIXED (e6500ab9, touchGIFPicture)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 0 WARNINGs, 3 NITs
**Self-generated:** 1
- [BLOCKER] ChatFiles.swift task id - a refetched GIF stays still --> FIXED (50d4a93d, gifFramesTask with hasFile)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 4 NITs
**Self-generated:** 1
- [BLOCKER] ios/LogicTests/main.swift - `let late` redeclared in its block --> FIXED (6711935d, lateGIF)
- [WARNING] ChatFiles.swift - no total cap on decoded frames across cards --> DEFERRED in part: a lower per-card budget would soften a typical 480 px GIF; instead cards on screen release frames on a memory warning (6711935d)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 6 NITs
**Self-generated:** 0
- [WARNING] ChatFiles.swift - nothing in CI exercises the drawing half --> listed on the PR; needs a device look in build 97
- NITs listed on the PR.

### Final Ledger (actionable)

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | BoardClient.swift | BRANCH | GIF shrunk to a still | FIXED | fdc9c260 |
| 2 | 3 | BLOCKER | ChatFiles.swift | SELF | duplicate binding | FIXED | 8eea8430 |
| 3 | 6 | BLOCKER | ChatFiles.swift | SELF | refetched GIF stays still | FIXED | 50d4a93d |
| 4 | 7 | BLOCKER | LogicTests/main.swift | SELF | duplicate test name | FIXED | 6711935d |
| 5 | 7 | WARNING | ChatFiles.swift | SELF | total frame memory | DEFERRED | memory-warning release |
| 6 | 8 | WARNING | ChatFiles.swift | BRANCH | drawing untested in CI | LISTED | PR body |

### NITs (non-blocking)
- Layout grows once per GIF on first arrival; soft still while decoding; GIFFrames cache not cleared on forgetChats; NSCache comment; auto-play images setting not read; thumbnails header comment (rounds 5 to 8).

### Strengths
- Decision made from the file's bytes, with real controls (PNG under a .gif name, PNG alongside, eviction order).
- Decoding serialized, off the main thread, cancellable, budgeted; Reduce Motion decodes one frame.
- VoiceOver hears the same card; non-GIF attachments unchanged.
