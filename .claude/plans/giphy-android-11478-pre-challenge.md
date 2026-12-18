---
pre_challenge: true
method: challenge-loop
branch: giphy-android-11478
diff_hash: 809e4f3706d9b320deb970a525ff22144d7b24b11d473a6185a53573567c57f8
validation: passed
subdir_audit: passed
timestamp: 2026-12-18T19:03:26Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 21 (1 BLOCKER, 6 WARNINGs, 1 CONVENTION, 13 NITs)
**Fixed:** 6 | **Deferred:** 2 | **Asked (awaiting user):** 0

Initial validation (6.0): passed, 524 pass, 0 fail.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above (no loop commit existed yet)
- [BLOCKER] android/app/src/main/java/io/kosmos/app/rooms/RoomsScreen.kt:478: the room's Send read the box as composed; a post started during the copy made submit return silently and the GIF was lost --> FIXED (6778cb2cfb: blocked read live from the poller, submit started undispatched, post answers at the tap)
- [WARNING] android/app/src/main/java/io/kosmos/app/board/RoomsPoller.kt:476: submit with a GIF on a busy box returned with no line --> FIXED (6778cb2cfb: says Gifs.roomBusy plus how to send again)
- [WARNING] android/app/src/main/java/io/kosmos/app/chat/ChatHost.kt:322: the chat could drop the GIF silently (dead scope, press in the air) after the preview had closed --> FIXED (6778cb2cfb: ChatPoller.queue answers at the tap; refusal keeps the preview with its copy)
- [WARNING] android/app/src/test/java/io/kosmos/app/GifsTest.kt:261: no test for blocked turning true during the copy, nor a busy room --> FIXED (6778cb2cfb: aSendStartedDuringTheCopyKeepsThePreviewAndItsCopy, aComposerThatDoesNotTakeTheGifKeepsThePreview, aGifArrivingWhileARoomPostIsOnItsWaySaysSo, queueStandsTheBubbleAtOnceOrSaysNoWithoutAsking)
- [NIT] ChatScreen.kt:414: onHoldForPress used as blocked (fixed: blocked is now false, the chat answers through queue)
- [NIT] GifsLogic.kt:11: KDoc named GifsLogicTest (fixed)
- [NIT] GifPreviewCard.kt:84: settings read on every recomposition (fixed: remembered per picture)
- [NIT] RoomsScreen.kt:479: Cancel in the room does not return focus
- [NIT] ChatHost.kt:278: rotation drops an open preview (documented in the plan)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 0
- [WARNING] android/app/src/main/java/io/kosmos/app/board/RoomsPoller.kt:487: a GIF post cleared the room's saved draft --> FIXED (c16e93f2f0: setDraft only for typed words; test asserts the draft is kept)
- [WARNING] android/app/src/main/java/io/kosmos/app/board/GifPreview.kt:38: a second /giphy during the copy cancelled it, leaving the copy unsent --> FIXED (c16e93f2f0: open refuses while sending and the box keeps the command; test aSecondGiphyWhileCopyingIsRefusedSoTheCopyIsSent). close() on leaving is DEFERRED: leaving ends the preview as on desktop, and the board sweeps unattached copies after an hour (engine/attachments.js ORPHAN_AGE_MS)
- [WARNING] android/app/src/main/java/io/kosmos/app/rooms/RoomsHost.kt:291: preview disposed when roomDrawn flips --> DEFERRED: roomDrawn stays true across list reloads (it needs the list non-null, which a reload keeps); it turns false only when the room is no longer shown (another tab, a board page over it, the session ended), which is leaving, as on desktop
- [CONVENTION] plan: rotation drops the preview: already stated in the plan ("a rotation drops it, like leaving"); confirmed resolved
- [NIT] GifPreview.kt:117: gif null check after the sending write (fixed: read first)
- [NIT] RoomsScreen.kt:340: stale gifLine after a non-command post (fixed: cleared on Post)
- [NIT] RoomsPoller.kt: gifWaited string in the poller (fixed: Gifs.roomBusy)
- [NIT] GifsTest.kt: Unconfined dispatcher hides interleavings (the two races now have gated tests)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** 0 of the above
**Converged**: no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | rooms/RoomsScreen.kt:478 | BRANCH | Stale box in room Send loses the GIF silently | FIXED | 6778cb2cfb |
| 2 | 1 | WARNING | board/RoomsPoller.kt:476 | BRANCH | GIF on a busy room box returns with no line | FIXED | 6778cb2cfb |
| 3 | 1 | WARNING | chat/ChatHost.kt:322 | BRANCH | Chat can drop the GIF after the preview closed | FIXED | 6778cb2cfb |
| 4 | 1 | WARNING | GifsTest.kt:261 | BRANCH | No test for the second blocked check or busy room | FIXED | 6778cb2cfb |
| 5 | 2 | WARNING | board/RoomsPoller.kt:487 | BRANCH | GIF post clears the saved draft | FIXED | c16e93f2f0 |
| 6 | 2 | WARNING | board/GifPreview.kt:38 | BRANCH | open() during the copy leaves it unsent | FIXED | c16e93f2f0 (close on leaving deferred: desktop parity, board sweeps orphans) |
| 7 | 2 | WARNING | rooms/RoomsHost.kt:291 | BRANCH | Preview disposed when roomDrawn flips | DEFERRED | flips only on leaving the room |
| 8 | 2 | CONVENTION | .claude/plans/ | BRANCH | Rotation limit not noted | DEFERRED | already in the plan |

### Failure check (rules removed on purpose, then restored)
Three rules were broken at once: the second blocked check after the copy, the room's draft guard for a GIF, and the command's word boundary. GifsTest ran 27, 3 failed, exactly the three tests named for them: aSendStartedDuringTheCopyKeepsThePreviewAndItsCopy, theRoomPostsTheCopyAsAnAttachmentAndNeverPutsItsLineInTheBox, onlyTheExactWordFirstInTheBoxIsTheCommand. The tree was clean afterwards.

### NITs (non-blocking, across all iterations)
- [NIT] RoomsScreen.kt: Cancel in the room does not return focus to the box (iterations 1, 3)
- [NIT] ChatHost.kt: refusal for a dead scope or a press in the air says "Still sending" (iteration 3)
- [NIT] ChatScreen.kt: the reply strip stays after a GIF is sent without reply_to (iteration 3)
- [NIT] RoomsPoller.kt: the busy-box GIF line is overwritten when the post in the air settles; unreachable from the UI (iteration 3)
- [NIT] GifsTest.kt: aSecondGiphyReplacesTheFirst does not gate the first search (iteration 3)
- [NIT] GifPreviewCard.kt: disabled() repeats clickable(enabled) (iteration 3)
- [NIT] GifPreview.kt: a copy may be left stored when the screen closes mid-copy, as on desktop (iteration 3)

### Strengths (across all iterations)
- Every decision is pure and tested in Gifs, mirroring gifPreviewOpen's sentences and transitions (iterations 1, 2, 3)
- Tight security posture: board-only picture route, GIF label and magic checked, 5 MB cap, names checked before any copy (iterations 1, 2, 3)
- Send learns at the tap whether the GIF was taken; a copy is reused, never made twice (iteration 3)
- Accessibility: polite live region, 48 dp buttons, Back cancels first, reduced motion honoured (iteration 2)
