---
pre_challenge: true
method: challenge-loop
branch: roomarchive-9644
diff_hash: 1300e50aa9a8bc52cedbc0b2e8ad9bb16f1934bcaedd6d38576bce0e4fdab40b
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T14:35:46Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes
**Total findings:** 48 (0 BLOCKERs, 12 WARNINGs, 5 CONVENTIONs, 31 NITs)
**Fixed:** 34 | **Deferred:** 3 | **Asked (awaiting user):** 0

kosmos#9644 slice 3: a project room's archive draws on the new (UIKit) list, so the old list draws a room only when
Settings > Diagnostics chooses it. Stacked on #9983 (roomuikit-9644). The diff hash is taken against origin/main while
#9983 is unmerged, so it covers #9983's changes too; once #9983 merges and this branch is rebased, the hash is taken
again. Checks each round: the app and the UI test type-check against the iOS simulator SDK (0 errors), room logic tests
1295 of 1295. No simulator on this Mac: the UI check (RoomListUITests' archive test, which fails on the code before
this change) runs on the pull request's own iPhone run. Final validation (6j) passed in a queued-heavy turn ending
08:35 CST: 603 pass, 0 fail, subdir audit clean.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] RoomView.swift - the archive's try-again line had its own id, so ChatList held the reader's place below it (off screen) --> FIXED (61f611df0c): it uses ChatList's own "earlier-failed" id with the archive's words
- [WARNING] RoomView.swift - a search started in the archive closed it with no new list, so the live rows replaced the archive's in place --> FIXED (61f611df0c)
- [CONVENTION] RoomView.swift - three comments still said the archive draws the old list --> FIXED (61f611df0c)
- [NIT] a dead no-match line in the archive's top, a dead uikitShowing handler, the test comment's width and coverage --> FIXED (61f611df0c)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] RoomView.swift - the send-count onChange sat outside the list's identity and fired on archive toggles, racing the way back --> FIXED (3ba9c1c0db): it reads the live room's count
- [WARNING] RoomView.swift - a page loading across the toggle kept the loading flag and hold --> FIXED (3ba9c1c0db)
- [NIT] a missing symbol named in a comment, a stale build-84 comment, a test message, precedence of ?? --> FIXED (3ba9c1c0db)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above
- [WARNING] RoomView.swift - the new list was made one update late (the epoch bump ran in a handler) --> FIXED (34a2df7df7): the archive is part of the list's identity
- [NIT] guard order in roomDiagCheckUIKit, a redundant reset, two comments overstating the wait, the negative check read once --> FIXED (34a2df7df7), one left (the open count on toggles keeps the old list's parity)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above
- [WARNING] RoomView.swift - the way back's flag could be set after the new list's onAppear had run --> FIXED (e63cf001d6): the handler also takes it once the list has appeared
- [WARNING] RoomView.swift - a send queued while the archive shows does not ask for the newest --> DEFERRED: no composer in the archive; written in the plan as known case (b)
- [NIT] stale epoch wording, a stale plan line, the archive-start line unasserted --> FIXED (e63cf001d6)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 2 CONVENTIONs, 3 NITs
**Self-generated:** 3 of the above
- [WARNING] RoomView.swift - the key repeats after a round trip, so a stale page passed the landing guard --> FIXED (b0689ffd93): compared with a count
- [CONVENTION] RoomView.swift - two comments described the old list's settle --> FIXED (b0689ffd93)
- [NIT] archive cells set roomEverDrew --> FIXED (b0689ffd93); an unreachable ordering note --> left

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above
- [WARNING] RoomView.swift - "seen" read the repeating key, so a Back before the archive's list appeared skipped the fresh state --> FIXED (e098382e2e): the key is built from the store's count of archives closed and never repeats
- [WARNING] RoomView.swift - an early atTop telling could be wiped by the fresh state --> FIXED (e098382e2e): the resets run in the handler, before the new list tells anything
- [NIT] the uikitShowing alias, a comment, the open count, a missing uikitShowing check --> one FIXED (e098382e2e), others left

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] RoomView.swift - the never-drew looks sat outside .id, so the live list after Back scheduled none --> FIXED (de6a4b657a): moved inside the list's identity
- [NIT] RoomStore.reset dropped a shown archive without counting a close --> FIXED (de6a4b657a); the plan's known case (a) had the order reversed --> FIXED; a test comment read as asserted --> FIXED; rows.isEmpty on toggles --> left (harmless by trace)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [NIT] a header comment now sits above freshUIKitList rather than loadOlderUIKit; the open count not told on a new list; a store-held live page's landing not counted after Back; the list's tellings not key-guarded; an ordering note on the way back
**Converged** - no new BLOCKER, WARNING or CONVENTION.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/Kosmos/RoomView.swift | BRANCH | archive try-again id held the reader below it | FIXED | 61f611df0c |
| 2 | 1 | WARNING | ios/Kosmos/RoomView.swift | BRANCH | search in the archive replaced rows in place | FIXED | 61f611df0c |
| 3 | 1 | CONVENTION | ios/Kosmos/RoomView.swift | BRANCH | stale comments (old list draws the archive) | FIXED | 61f611df0c |
| 4 | 2 | WARNING | ios/Kosmos/RoomView.swift | BRANCH | send-count onChange fired on toggles | FIXED | 3ba9c1c0db |
| 5 | 2 | WARNING | ios/Kosmos/RoomView.swift | SELF | page loading across the toggle | FIXED | 3ba9c1c0db |
| 6 | 3 | WARNING | ios/Kosmos/RoomView.swift | SELF | new list made one update late | FIXED | 34a2df7df7 |
| 7 | 4 | WARNING | ios/Kosmos/RoomView.swift | SELF | way-back flag set after onAppear | FIXED | e63cf001d6 |
| 8 | 4 | WARNING | ios/Kosmos/RoomView.swift | SELF | send while the archive shows | DEFERRED | plan known case (b) |
| 9 | 5 | WARNING | ios/Kosmos/RoomView.swift | SELF | key repeats after a round trip | FIXED | b0689ffd93 |
| 10 | 5 | CONVENTION | ios/Kosmos/RoomView.swift | SELF | comments described the old settle | FIXED | b0689ffd93 |
| 11 | 6 | WARNING | ios/Kosmos/RoomView.swift | SELF | "seen" read the repeating key | FIXED | e098382e2e |
| 12 | 6 | WARNING | ios/Kosmos/RoomView.swift | SELF | early atTop wiped by fresh state | FIXED | e098382e2e |
| 13 | 7 | WARNING | ios/Kosmos/RoomView.swift | SELF | never-drew looks outside .id | FIXED | de6a4b657a |

### NITs (non-blocking, across all iterations)
- the open count is not told when a new list starts (iterations 3, 6, 8; the old list's swap did the same)
- the UIKit list's tellings are not guarded by the key (iteration 8)
- a live page held by the store across the archive is not counted as landing after Back (iteration 8)
- a header comment sits above freshUIKitList (iteration 8)
- the archive's earlier pages and its try-again line are not run by the UI check (the sample archive has none; named in the plan and the test)

### Strengths (across all iterations)
- The list's identity changes in the same update as the rows, from the store's own count, so no update applies one part's rows to the other's list
- Each piece of fresh state is reset where its writer cannot race it: tellings in the handler, drawn rows at the first appearance
- The UI check asserts the archive's own rows and start line on the UIKit list and the live boundary absent, then the way back as before
- The plan names its known cases and weakest premises
