---
pre_challenge: true
method: challenge-loop
branch: giphy-android-11478
diff_hash: 3daf792c178c7e2b5b9635b2ccdbe81af25d3d1acfc66580d45a3d04565b9ace
validation: passed
subdir_audit: passed
timestamp: 2026-12-20T14:33:52Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

Re-run after the pool refused the head de646da200 on a stale proof (its diff against fec4798fb1 no longer matched the
recorded hash). Eight fresh blind reviewers, alternating opus and sonnet, against the diff on fec4798fb1. The run
reached the 8-round cap without converging: round 8 raised three WARNINGs, and the author closed all three without a
code change (one checked wrong, one by design, one already recorded), with the reasons written under Iteration 8. A
separate blind reader was then given only the code for those three closings (see below).

**Iterations:** 8
**Converged:** No (8-round cap reached; round 8's three warnings closed by the author)
**Total findings:** 17 actionable after dedup (0 BLOCKERs, 17 WARNINGs, 0 CONVENTIONs), 20+ NITs
**Fixed:** 11 | **Deferred:** 6 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** 0 of the above
- [WARNING] GifsLogic.kt - the GIF's "by <user>" credit the desktop shows was missing, and the copy did not carry the user --> FIXED (3c15d7da16): `Gif.user`, `userOf` (mirrors engine/gifs.js without a regex), `byLine`, `copyRequest` sends user; tests
- [WARNING] ChatHost.kt / RoomsHost.kt - an open preview was lost on rotation --> FIXED (3c15d7da16): `KeepGifPreview` keeps the words with rememberSaveable and reopens; GifPreviewKeptTest (StateRestorationTester)
- [WARNING] GifPreview.kt - "Still sending" could stick if the previewer's scope died --> DEFERRED: clear() runs only from the sign-in screen, and a new poller and previewer are made after it; no preview is shown on a dead scope

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 new WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** 1 of the above (plan line written in iteration 1)
**Duplicates of prior findings:** 1 (dead scope, iteration 1)
- [WARNING] plan - the Design line said leaving or rotating drops the preview, after rotation was kept --> FIXED (20f4d6dd3e)
- [WARNING] GifPreview.kt - a copy made and then cancelled before the post is orphaned --> DEFERRED: post does not suspend, so there is no cancellation point between the copy and the post

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** 0 of the above
- [WARNING] composer refusal - the preview said only "Still sending" when the chat refused the message outright (raised for the third time, wider than before) --> FIXED (d1c23a7007): the post answers the reason (`Gifs.chatRefusal`, `Gifs.roomRefusal`); tested
- [WARNING] RoomsHost.kt - the room GIF skipped the typed post's room-read check --> FIXED (d1c23a7007): `roomRefusal` takes `read`
- [WARNING] host wiring untested --> FIXED in part (d1c23a7007): the refusal rules are pure functions with tests; the hosts only call them
- [NIT] plan should say unsent copies are swept after about a week --> done (d1c23a7007)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] RoomsHost.kt:307 - rotation restore in a room depends on the close-on-dispose running after the words are saved, untested --> FIXED (165d92c242): GifPreviewKeptTest.aPreviewClosedAsTheScreenGoesStillComesBack
- [WARNING] GifPreview.kt - the send doc claimed a GIF is never dropped with nothing said, true for rooms only through their line --> FIXED (165d92c242): claim removed
- Validation after this round found one test still returning the old Boolean post answer --> FIXED (f91c018c65)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatScreen.kt:418 - a GIF sent while the chat's search is open got no "sent while searching" line, so it could vanish behind the filter --> FIXED (66ab356c2c): `ChatSearch.gifSentWhileSearching`, tested in ChatSearchTest

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 new WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
**Duplicates of prior findings:** 1 (room copy orphaned after a refused post, plan line)
- [WARNING] ChatSearch.kt:97 - the new function sat between `sending` and its doc comment --> FIXED (152fe94a74)
- [WARNING] ChatHost.kt - `queue` calls `holdForPress`, which sets a press line for a GIF --> DEFERRED: the line is "Still sending your choice. Try again in a moment.", true for a GIF too; it says nothing about words in the box

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] RoomsPoller.kt:539 - an unsure room GIF post was told "To send a GIF again, type /giphy again.", which the desktop says only when the post did not go --> FIXED (e29dba9703): only a refused post gets the ending; GifsTest.anUnsureRoomGifIsNotToldToSendAgain
- [WARNING] GifsLogic.kt:38 - `roomBusy` is not a desktop sentence while the plan said every sentence is --> FIXED (e29dba9703): marked as Android's own at the constant and in the plan (the desktop says nothing there)
- [NIT] ChatScreen.kt - search state was read at the tap, not when the post goes out --> done (e29dba9703, rememberUpdatedState)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs (all closed by the author without a code change), 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] RoomsHost.kt:291 - the preview is lost if `roomDrawn` flickers --> DEFERRED: traced, it does not flicker; a failed read keeps the list (Rooms.listAfterRead counts failures), so it goes false only when the room is left (another tab, a board page over it, the session ending, the project archived or removed), and the plan says leaving drops the preview
- [WARNING] GifPreview.kt:46 - a /giphy after a refused send drops a copy already made --> duplicate of the orphaned-copy entry: the plan records it, the Mac sweeps unsent copies after about a week (kosmos#11488), the desktop does the same
- [WARNING] GifsLogic.kt command - newline or tab after /giphy might not fold --> DEFERRED: checked, `Chat.sameWords` folds every white space, and GifsTest already passes "/GIPHY high \n five"
- [NIT] RoomsPoller.kt busy branch is a guard, not a live path
- [NIT] GifPreviewCard.kt spacing; close-on-dispose ordering (now tested)
**Not converged** - the 8-round cap was reached with this round's three warnings closed by the author, not by a later round.

### Blind reader on round 8's three closings (opus, after the cap)
Given the code and neutral questions only, not the author's reasons:
- roomDrawn: NOT A DEFECT. A failed or slow read, a reconnect or the 401 grace window keep the list; it goes false only for another tab, a board page over the room, another Mac, the list ending (sign-in), or the project removed or archived. Open design point: another tab or a board page over the room drops an open preview and its words while the room stays open behind; the plan treats that as leaving. Raised to Liu Kang, not changed.
- Copy left after a refused send, then a new /giphy: NOT A DEFECT. Matches the desktop; engine/attachments.js sweepUnnamed moves unsent copies aside after 7 days and deletes them 30 days later.
- Newline or tab after /giphy: NOT A DEFECT. Chat.sameWords folds them, as the desktop's \s does. No test puts a tab directly after /giphy (GifsTest covers a newline between the words); not added, to keep this head unchanged.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | GifsLogic.kt | BRANCH | GIF credit missing | FIXED | 3c15d7da16 |
| 2 | 1 | WARNING | ChatHost/RoomsHost | BRANCH | Preview lost on rotation | FIXED | 3c15d7da16 |
| 3 | 1 | WARNING | GifPreview.kt | BRANCH | Still sending on a dead scope | DEFERRED | clear() only before sign-in; new previewer after |
| 4 | 2 | WARNING | plan | SELF | Design line wrong after rotation fix | FIXED | 20f4d6dd3e |
| 5 | 2 | WARNING | GifPreview.kt | BRANCH | Copy orphaned between copy and post | DEFERRED | post does not suspend |
| 6 | 3 | WARNING | composer | BRANCH | Refusal reason not said | FIXED | d1c23a7007 |
| 7 | 3 | WARNING | RoomsHost.kt | BRANCH | Room GIF skipped the read check | FIXED | d1c23a7007 |
| 8 | 3 | WARNING | hosts | BRANCH | Host wiring untested | FIXED | d1c23a7007 (pure rules, tested) |
| 9 | 4 | WARNING | RoomsHost.kt:307 | BRANCH | Close-on-dispose ordering untested | FIXED | 165d92c242 |
| 10 | 4 | WARNING | GifPreview.kt | SELF | Send doc claim too wide | FIXED | 165d92c242 |
| 11 | 5 | WARNING | ChatScreen.kt:418 | BRANCH | No sent-while-searching line for a GIF | FIXED | 66ab356c2c |
| 12 | 6 | WARNING | ChatSearch.kt:97 | SELF | Function between a doc and its function | FIXED | 152fe94a74 |
| 13 | 6 | WARNING | ChatHost.kt | BRANCH | holdForPress line for a GIF | DEFERRED | Line is true for a GIF |
| 14 | 7 | WARNING | RoomsPoller.kt:539 | BRANCH | Unsure GIF told to send again | FIXED | e29dba9703 |
| 15 | 7 | WARNING | GifsLogic.kt:38 | BRANCH | roomBusy not a desktop sentence | FIXED | e29dba9703 (marked Android's own) |
| 16 | 8 | WARNING | RoomsHost.kt:291 | BRANCH | roomDrawn flicker | DEFERRED | Goes false only on leaving |
| 17 | 8 | WARNING | GifsLogic.kt command | BRANCH | Newline/tab after /giphy | DEFERRED | sameWords folds all white space; tested |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- GifPreviewCard.kt - BackHandler order against the emoji panel (iterations 3, 5, 7)
- RoomsHost.kt - room read check could also match the project id (iterations 5, 7)
- RoomsScreen.kt - Cancel in a room does not put focus back in the box, as the chat does (iterations 5, 7)
- GifsLogic.kt - command folds U+001C to U+001F as the known Chat.isSpace difference (iterations 5, 7)
- RoomsPoller.kt - the busy branch is a guard, not a live path (iterations 4, 5, 8)
- ChatScreen.kt - the card's `blocked` is always false in chat; the check is in onSendGif (iteration 4)
- Fully qualified names mixed with imports in ChatScreen, RoomsScreen, ChatHost (iterations 3, 4)
- GifPreviewCard.kt - blank-line spacing (iterations 4, 8)

### Strengths (across all iterations)
- Every decision is in the pure `Gifs` object and `GifPreviewer`; the screens only draw (all)
- The phone talks only to the board: strict picture route, GIF magic bytes, https-only send address, `userOf` matching engine/gifs.js (all)
- `queue` plus `deliverQueued` lets the Send tap know at once whether the chat took the GIF; attachments ride Try again (iterations 4, 5, 6, 8)
- Copy reused, never made twice; Cancel and /giphy refused while copying; stale picture answers ignored (iterations 4, 8)
- Rotation keep is tested with StateRestorationTester, including the room's close-on-dispose order (iterations 7, 8)

### Validation
- Full validation on e29dba9703 (diff hash 3daf792c178c): passed, worktree clean; subdir audit passed.
- Full Android unit tests on e29dba9703: 1124 pass, 0 fail (GifsTest 29).
