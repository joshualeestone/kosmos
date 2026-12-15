---
pre_challenge: true
method: challenge-loop
branch: iospins-11129
diff_hash: d82859ddefc39645065b2f4e561123a9bb50480f566450617a3e37283f4ffb62
validation: passed
subdir_audit: passed
timestamp: 2026-12-15T04:58:38Z
iterations: 12
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 12
**Converged:** No. The loop first ended at iteration 8 by the standing usage rule (Splinter, 2026-10-22 and 10-26: at most 8 rounds unless a BLOCKER is open). After the PR opened, PigeonPete found the CI test count for DesignShotsUITests still at 3 (the class now has 5); that fix came after the proof, so by Splinter's 12-07 rule (a line after the proof needs a round) iterations 9 to 11 reviewed it and their own fixes. Iteration 11's two fixes (a UI-test assertion and a text colour) had no further review round; the validation (6j) passed on that head. Iteration 12 reviewed the gap Mona Lisa's design ruling asked for (8a2c9efb5e) and only that commit, so iteration 11's two fixes still have had no further round; it raised one WARNING, deferred with its reason in the plan, and no code changed after it. Validation passed again on the final head.
**Total findings:** 31 in the ledger (3 BLOCKERs, 27 WARNINGs, 1 CONVENTION) plus NITs; some iterations' convention and nit findings are listed in their sections only
**Fixed:** 23 | **Deferred:** 8 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (ITER_COMMITS empty)
- [WARNING] ios/Kosmos/ProjectsView.swift: reset() did not clear pins --> FIXED (645b7e4b5)
- [WARNING] ios/Kosmos/ProjectsView.swift: pin/unpin awaited the re-read before answering --> FIXED (645b7e4b5)
- [WARNING] ios/Kosmos/ProjectsView.swift: a failure note was never cleared --> FIXED (645b7e4b5)
- [WARNING] ios/Kosmos/RoomView.swift: Unpin and Undo tap targets under 44 pt --> FIXED (645b7e4b5)
- [WARNING] ios/Kosmos/RoomView.swift: kind label contrast --> FIXED (645b7e4b5)
- [NIT] post id regex, pinsOpen pruning, in-flight Undo comment, line height --> FIXED (645b7e4b5)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [BLOCKER] ios/Kosmos/RoomView.swift: the strip had no height cap --> FIXED (3286c32e0)
- [WARNING] ios/Kosmos/ProjectsView.swift: a read in flight could put back an unpinned pin --> FIXED (3286c32e0, pinsChangedAt)
- [WARNING] ios/Kosmos/RoomView.swift: a replaced Undo vanished silently --> FIXED (3286c32e0)
- [WARNING] ios/Kosmos/RoomView.swift: claimed race on the Undo token --> DEFERRED: token per Unpin already guards it
- [NIT] post line 32 pt --> FIXED (3286c32e0)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/RoomView.swift: strip hidden in the archive and a search, unlike the board --> FIXED (8fbd55357)
- [WARNING] ios/Kosmos/RoomView.swift: cap from the screen, not the room's height --> FIXED (8fbd55357)
- [WARNING] ios/Kosmos/RoomView.swift: each pin line 88 pt or more --> FIXED (8fbd55357)
- [NIT] room-wide Undo busy flag, Expanded/Collapsed value, no-recursion comment, pure read rule --> FIXED (8fbd55357)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the held-notice comment, displaced by the iteration 3 rewrite)
- [WARNING] ios/Kosmos/RoomView.swift: held-notice comment separated from heldNotice --> FIXED (2ded9b011)
- [WARNING] ios/Kosmos/RoomView.swift: Unpin of a gone post drops another kind's Undo --> DEFERRED: the board's handler does the same and says so
- [NIT] ios/Kosmos/BoardRoom.swift: kind pattern looser than the server's --> FIXED (2ded9b011)
- [NIT] doubled kind for VoiceOver; failed unpin re-reads --> no change (as the board)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above (the maxHeight frame and the archive comment, both from iteration 3)
- [BLOCKER] ios/Kosmos/RoomView.swift: a maxHeight-only frame grows to the cap even with one pin --> FIXED (22cdedee3, measured exact height)
- [WARNING] ios/Kosmos/ProjectsView.swift: Pin to the top waited for a read to show --> FIXED (22cdedee3)
- [WARNING] ios/LogicTests/room/main.swift: comment said "not in the archive" --> FIXED (22cdedee3)
- [NIT] maxShare comment, plan wording --> FIXED (22cdedee3); narrow layout, room vs viewport height --> no change

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above (measured height, from iteration 5)
- [WARNING] ios/Kosmos/RoomView.swift: the strip could empty for a frame between Unpin and its Undo --> FIXED (9b047105f)
- [WARNING] ios/Kosmos/RoomView.swift: zero height before the first measurement --> DEFERRED: the strip first appears with the room's posts, and a reappearance keeps its last measurement
- [WARNING] ios/Kosmos/BoardRoom.swift: a row the phone cannot parse shows as gone --> DEFERRED: parseRoom needs only id and text, which every server post row carries, and the thread drops the same rows
- [CONVENTION] ios/KosmosUITests/DesignShotsUITests.swift: fixed sleep --> DEFERRED: the file's existing design-shot pattern
- [NIT] .id(p.id) comment --> FIXED (9b047105f); newest-only reads, source-text checks --> no change

#### Iteration 7
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [BLOCKER] ios/Kosmos/ComposerExtras.swift: smallHeight did not count the Pin row, clipping the sheet's last row --> FIXED (5d5bbe1fd)
- [WARNING] ios/LogicTests/room/main.swift: no check on the sheet height --> FIXED (5d5bbe1fd, plus a design shot of the sheet)
- [NIT] strip bottom rule, plan's VoiceOver claim --> FIXED (5d5bbe1fd); UIScreen.main, failed re-pin re-read --> no change

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (first-frame height, deferred in iteration 6)
- [WARNING] ios/Kosmos/RoomView.swift: Pin offered on posts with no server id --> FIXED (1a435fcb2)
- [WARNING] ios/Kosmos/ProjectsView.swift: a read could land between Unpin's answer and the Undo --> DEFERRED: no await between them on the main actor
- [CONVENTION] ios/LogicTests/room/main.swift: source-text wiring checks --> DEFERRED: the suite's established style; behaviour is covered by the pure-function checks
- [NIT] UIScreen fallback, onChange form, pin() declarations --> no change

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs (plus the post-proof CI count fix, c8f813b1f, found by PigeonPete)
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/RoomView.swift: an Undo made before an account or computer switch could pin a different post after it --> FIXED (7971c5c8a, Undo carries chatEpoch)
- [NIT] misplaced read-rule comment, smallHeight doc, plan's design-shot list and untested UI tests --> FIXED (7971c5c8a); sheet order, 12 pt over-count --> no change

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above (both on iteration 9's epoch fix)
- [WARNING] ios/Kosmos/RoomView.swift: Undo line still drawn after a switch --> FIXED (af8143d52)
- [WARNING] ios/Kosmos/RoomView.swift: Undo's epoch read after the answer --> FIXED (af8143d52, read as the request goes)
- [WARNING] ios/Kosmos/ProjectsView.swift: replaced-status wording read before the request --> DEFERRED: announcement only, the next read corrects the strip

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
**Self-generated:** 1 of the above (the sheet shot from iteration 7)
- [WARNING] ios/KosmosUITests/DesignShotsUITests.swift: the sheet shot checked Copy text, not its last row --> FIXED (c9979f299, Delete or Block must be tappable)
- [CONVENTION] .claude/plans/iospins-11129.md: the new UI tests have not run --> DEFERRED: stated in the plan; CI runs them
- [NIT] pinned-by colour and wrap --> FIXED (c9979f299); open line after a switch, UIScreen fallback, deleted post in strip --> no change

#### Iteration 12
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the gap)
- [WARNING] ios/Kosmos/RoomView.swift: with a search bar, seal line or archive heading between the banner and the strip, the gap shows below that line --> DEFERRED: it follows the banner alone, as the design ruling says (reason in the plan)
- [NIT] the strip can reach its cap plus 8 pt while the banner shows; the check names the condition literally --> no change

### Final Ledger

Origin and the Self-generated counts were recorded from reading each finding against the earlier fix that wrote the line, not from the 6c-bis blame lookup, so they are a judgement and not a measurement.

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ProjectsView.swift | BRANCH | reset() kept pins | FIXED | 645b7e4b5 |
| 2 | 1 | WARNING | ProjectsView.swift | BRANCH | re-read awaited | FIXED | 645b7e4b5 |
| 3 | 1 | WARNING | ProjectsView.swift | BRANCH | note never cleared | FIXED | 645b7e4b5 |
| 4 | 1 | WARNING | RoomView.swift | BRANCH | tap targets | FIXED | 645b7e4b5 |
| 5 | 1 | WARNING | RoomView.swift | BRANCH | label contrast | FIXED | 645b7e4b5 |
| 6 | 2 | BLOCKER | RoomView.swift | BRANCH | no height cap | FIXED | 3286c32e0 |
| 7 | 2 | WARNING | ProjectsView.swift | BRANCH | stale read restores pin | FIXED | 3286c32e0 |
| 8 | 2 | WARNING | RoomView.swift | BRANCH | silent Undo replace | FIXED | 3286c32e0 |
| 9 | 2 | WARNING | RoomView.swift | BRANCH | Undo token race | DEFERRED | token already guards |
| 10 | 3 | WARNING | RoomView.swift | BRANCH | hidden in archive/search | FIXED | 8fbd55357 |
| 11 | 3 | WARNING | RoomView.swift | BRANCH | screen-height cap | FIXED | 8fbd55357 |
| 12 | 3 | WARNING | RoomView.swift | BRANCH | tall pin lines | FIXED | 8fbd55357 |
| 13 | 4 | WARNING | RoomView.swift | SELF | displaced comment | FIXED | 2ded9b011 |
| 14 | 4 | WARNING | RoomView.swift | BRANCH | gone-post Unpin drops Undo | DEFERRED | as the board |
| 15 | 5 | BLOCKER | RoomView.swift | SELF | maxHeight frame grows | FIXED | 22cdedee3 |
| 16 | 5 | WARNING | ProjectsView.swift | BRANCH | Pin waits for read | FIXED | 22cdedee3 |
| 17 | 5 | WARNING | room/main.swift | SELF | wrong comment | FIXED | 22cdedee3 |
| 18 | 6 | WARNING | RoomView.swift | BRANCH | strip empties a frame | FIXED | 9b047105f |
| 19 | 6 | WARNING | RoomView.swift | SELF | first-frame height | DEFERRED | appears with posts |
| 20 | 6 | WARNING | BoardRoom.swift | BRANCH | unparsable row shows gone | DEFERRED | rows always parse |
| 21 | 7 | BLOCKER | ComposerExtras.swift | BRANCH | sheet height omits Pin row | FIXED | 5d5bbe1fd |
| 22 | 7 | WARNING | room/main.swift | BRANCH | no sheet height check | FIXED | 5d5bbe1fd |
| 23 | 8 | WARNING | RoomView.swift | BRANCH | Pin on unnumbered post | FIXED | 1a435fcb2 |
| 24 | 8 | WARNING | ProjectsView.swift | BRANCH | unpin window | DEFERRED | no await between |
| 25 | 9 | WARNING | RoomView.swift | BRANCH | Undo across account switch | FIXED | 7971c5c8a |
| 26 | 10 | WARNING | RoomView.swift | SELF | Undo line after switch | FIXED | af8143d52 |
| 27 | 10 | WARNING | RoomView.swift | SELF | epoch read late | FIXED | af8143d52 |
| 28 | 10 | WARNING | ProjectsView.swift | BRANCH | replaced-status wording | DEFERRED | announcement only |
| 29 | 11 | WARNING | DesignShotsUITests.swift | SELF | sheet shot checks wrong row | FIXED | c9979f299 |
| 30 | 11 | CONVENTION | iospins-11129.md | BRANCH | UI tests not yet run | DEFERRED | CI only |
| 31 | 12 | WARNING | RoomView.swift | SELF | gap also shows below a line between banner and strip | DEFERRED | follows the banner, as ruled |

### Outstanding questions
None.

### NITs (non-blocking, across all iterations)
- UIScreen.main as the fallback before the room is measured (iterations 7, 8)
- Source-text wiring checks are brittle to reformatting (iterations 6, 8)
- The phone's narrow layout puts Unpin beside the post, not on the kind line (iteration 5)
- A failed re-pin or unpin re-reads the room (iterations 4, 7)

### Strengths (across all iterations)
- The stale-read guard (roomPinsReadApplies with pinsChangedAt) is a tested pure function with a mutation check
- Requests validate project, post id and kind against the server's own patterns before building a path
- Every user-facing sentence is tied by test to web/index.html, so the phone and the board cannot drift
- The shared long-press sheet changes only through an optional pin, so direct chats are unchanged
- 44 pt targets, VoiceOver labels matching the board's aria-labels, expanded/collapsed values
