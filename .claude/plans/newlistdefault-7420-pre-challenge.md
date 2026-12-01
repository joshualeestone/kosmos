---
pre_challenge: true
method: challenge-loop
branch: newlistdefault-7420
diff_hash: 83d686402796a615e04601d1e41164317a1158511f9df3106e884d70a8901c6f
validation: passed
subdir_audit: passed
timestamp: 2026-12-01T21:24:42Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (cap 8, Splinter's standing rule)
**Converged:** No (stopped at the 8-round cap; round 8's one new finding was checked and deferred, so the loop did not get a zero-new round)
**Total findings:** 43 (0 BLOCKERs, 17 WARNINGs, 2 CONVENTIONs, 24 NITs; repeats of earlier entries not counted; the 17th warning is After the cap's)
**Fixed:** 26 | **Deferred:** 17 | **Asked (awaiting user):** 0

After the loop, Mona Lisa read the round 8 deferral and found a real warning in the window it touched; fixed at
af8719b099 and read again by her with no findings (below, "After the cap").

Validation: test:pre-pr and build PASSED at af8719b099 (484 pass, 0 fail, normal priority; hash 83d686402796); subdir
CLAUDE.md audit passed. iOS: all 30 logic runners passed and the app built (Debug, iphoneos27.0) at af8719b099. No
simulator run yet (none on this Mac before 18:00): NewChatListSwitchUITests and the UIKit shards run in this PR's CI and
locally after 18:00.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatView.swift diagCheckUIKit: a blank after a return to the chat could go unreported (onAppear reset drawn-once; endSeen kept) --> FIXED (c065d80aae)
- [WARNING] ChatView.swift diagLines: viewport, stack width and keyboard were measured only on the lazy list --> FIXED (c065d80aae): measured on the new list too
- [WARNING] ChatView.swift:656 onScreen counts hosted cells' onAppear, so the check leans toward silence --> DEFERRED: stated in the plan's weakest premise ("0 blank" is a floor)
- [WARNING] branch unproven (no compile or run shown) --> DEFERRED: by design; compiled and logic-tested since, simulator checks before merge
- [WARNING] NewChatListSwitchUITests: no check of a never-touched switch --> FIXED (c065d80aae): KOSMOS_SAMPLE_UIKITLIST_UNSET arm
- [NIT] logic block tested a copy of the expression --> FIXED in iteration 2 (Board.uikitListChosen)
- [NIT] "defaults agree" check could pass both false --> FIXED (c065d80aae)
- [NIT] two report lines start with "list" --> DEFERRED: keeps captures comparable with builds 76 to 78
- [NIT] a long comment line --> FIXED (c065d80aae)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 1 of the above (the never-drew look, from iteration 1's fix)
- [WARNING] ChatView.swift:794 the check had one look at open and none at a send --> FIXED (8e3e2fc209): a second timed look and one after each send
- [WARNING] room/main.swift:663 behavioural check re-implemented the read --> FIXED (8e3e2fc209): Board.uikitListChosen, called by both
- [WARNING] ChatView.swift:787 drawn-once carried across a rebuild --> DEFERRED: the new list is never rebuilt; a chat change clears it
- [CONVENTION] NewChatListSwitchUITests comment: the arm depends on no KOSMOS_SAMPLE_UIKITLIST --> FIXED (8e3e2fc209)
- [NIT] "list" line naming --> duplicate of iteration 1
- [NIT] long comments --> DEFERRED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the after-send look, iteration 2)
- [WARNING] ChatView.swift:1479 a tall send's bubble (not a row) read as a blank --> FIXED (b491d4677b): the lazy list's send exemption; the comment claiming no false reports deleted
- [WARNING] NewChatListSwitchUITests:86 the never-touched arm could pass on a reused simulator's stored on --> FIXED (b491d4677b): stores off first, then relaunches with the key forgotten
- [NIT] new function between listBlank and its comment --> FIXED (b491d4677b)
- [NIT] duplicated comment in room/main.swift --> FIXED (b491d4677b)
- [NIT] broken comment wrap in the UI test --> FIXED (b491d4677b)
- [NIT] deferred check uses the items of its tick --> DEFERRED: the lazy list's same pattern

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs (2 more matched earlier entries), 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the open looks, iteration 2)
- [WARNING] ChatView.swift:152 open looks not tied to the chat open --> FIXED (6d78f831b9): epoch and visible checked
- [WARNING] ChatView.swift:806 timers per send --> DEFERRED: three short timers per send, each guarded
- [NIT] viewport trace volume --> DEFERRED: the lazy list's same trace
- [NIT] "defaults agree" partly a source match --> DEFERRED (removed as redundant in iteration 5)
- [NIT] long guard, partial trace --> DEFERRED

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs (1 more matched), 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatView.swift:1476 the check ran under a finger or a fling --> FIXED (3a376501e6): looks again once the scroll rests, at the look and after the confirm wait; a room check pins it
- [WARNING] ChatView.swift:1450 heights from hosted cells read as unusable --> FIXED (3a376501e6): the comment says the positions are unusable and the heights (a size) are not
- [NIT] no back-in-front look on the new list --> FIXED in iteration 6
- [NIT] redundant "agree" block --> FIXED (3a376501e6): removed
- [NIT] comment broken mid-sentence --> FIXED (3a376501e6)
- [NIT] ui-sample.sh comment too long --> FIXED (3a376501e6)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatView.swift:1448 diagBackInFront needed !endSeen, which the new list can set before drawing --> FIXED (436b7c2ca9)
- [NIT] "not yet acting" trace may repeat --> DEFERRED: noise only
- [NIT] comment wording on the default arm --> DEFERRED
- [NIT] the never-touched arm means something in the lazy arm only --> duplicate of iteration 2

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs (2 matched earlier entries), 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [CONVENTION] ChatView.swift:66 "for one build" with nothing tracking it --> FIXED (48dd9df582): the comment states the decision instead of a deadline
- [NIT] the finger re-look ran after the one report --> FIXED (48dd9df582): !diagDone first
- [NIT] plan said "must agree" --> FIXED (48dd9df582)
- [NIT] deferred checks capture the tick's items --> duplicate of iteration 3
- [NIT] store-off step credited wrongly --> DEFERRED: it is what defeats a reused simulator's stored on

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (3 matched earlier entries), 1 CONVENTION (matched), 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatView.swift:743 the lazy list's keyboard handlers might also fire with the new list --> DEFERRED: the handlers are in conversationLazy, which is not drawn when the new list is (see After the cap)
- [NIT] the +4 s look unnamed --> DEFERRED
- [NIT] the send look's timing not stated --> DEFERRED
- [NIT] source matches are brittle --> DEFERRED: the file's convention

### After the cap
Mona Lisa read the round 8 deferral at 48dd9df582: the handlers cannot act, but work the lazy list QUEUED while drawn
with the thread still loading (settled keyboard looks, a blank's rebuild) could run after the new list replaced it,
through scrollBox.view. FIXED (af8719b099): lazyListShowing, the same condition `conversation` uses, guards
settledPutBack and recoverEmpty; a room check pins it and fails with the settledPutBack guard removed (perturbed and
restored). She read af8719b099: no findings (the guard never blocks the lazy list while drawn; no other path writes
through scrollBox).

### NITs and strengths
Strengths named across rounds: the default in one tested function that keeps a stored off; the report shared by both
lists and naming the list; a check that reports and never repairs, once per open, epoch-guarded; the plan names its
weakest premise and a rollback (79 ships default off if the new list shows blanks on Josh's phone).
