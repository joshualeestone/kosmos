---
pre_challenge: true
method: challenge-loop
branch: openunread-11766
diff_hash: 8a60b0e7cf7522e4cd94192297914a0c94f0db3380e6a7bf5f72a1467b3fe671
validation: passed
subdir_audit: passed
timestamp: 2026-12-23T09:01:19Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 9 actionable (1 BLOCKER, 8 WARNINGs, 0 CONVENTIONs), plus 1 validation red; NITs listed below
**Fixed:** 4 | **Deferred:** 5 | **Asked (awaiting user):** 0

Validation order note: on this repo the full suite runs through the shared queue, so it ran after the review converged
(the author's standing rule), not before iteration 1. Its first run was red on one source test that pinned the old guard
line; that fix was committed and reviewed as iteration 5, and the second run passed (735 tests, 0 fail).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (Opus 5.5)
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] ios/KosmosUITests/DuoFoldUITests.swift:15 — listRow read Dana's composer frame after Cleo's chat replaced it, so the second half of the two-pane test failed every run --> FIXED (529695efe7): the edge is the open chat pane's
- [WARNING] ios/Kosmos/ChatView.swift:533 — one chatOnScreen value shared by two chats of the same agent in two tabs; onDisappear/onAppear order could clear the showing one --> FIXED (529695efe7): chatsShown keyed by a per-view UUID
- [NIT] ChatView onDisappear info-page case, listRow query cost, one-column test comment --> FIXED (529695efe7)

#### Iteration 2
**Reviewer model:** sonnet (Sonnet 5.5)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/ChatView.swift:569 — no test fails if markDmSeen(in: $0) is reverted --> FIXED (bf9c8d7f5a): ios.chat-seen-on-new-read-11766.test.js, mutant (old closure) reddens it
- [NIT] onChange(of: agent.session) re-registers; comment wording; a vacuous logic control removed --> FIXED (bf9c8d7f5a)

#### Iteration 3
**Reviewer model:** opus (Opus 5.5)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/BoardClient.swift:234 — chatsShown @Published redraws the hierarchy on each chat open/close --> DEFERRED: the same object already publishes agents every 5 s, redrawing the same hierarchy; one publish per open/close is small beside it, and a second object would be a second copy of one fact
- [NIT] ios/Kosmos/ChatView.swift:1337 — stale comment above markDmSeen --> FIXED (78c42f56d8)

#### Iteration 4
**Reviewer model:** sonnet (Sonnet 5.5)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above

(Validation run 1 red after iteration 4: engine/needsyouack-8024.test.js pinned the old guard line --> FIXED 7e7ada518e)

#### Iteration 5
**Reviewer model:** opus (Opus 5.5)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/BoardLogic.swift:796 — the open chat's replies are left out whether or not the seen request reached the Mac --> DEFERRED: the person is looking at those replies, so they are read; with the Mac unreachable the list shows as not updating and draws no counts at all
- [WARNING] ios/KosmosUITests/DuoFoldUITests.swift:9 — measured on the regular-size stand-in, not the real Duo simulator --> DEFERRED: the plan's named weakest premise, to be recorded on the card and PR; ios-duo.yml runs upright with its own expectations, while these tests rotate
- [WARNING] ios/Kosmos/ChatView.swift:572 — the count can come back while the info page is over the chat --> DEFERRED: it shows only replies the Mac has not yet marked seen (one read's window, or ones that truly arrived while the chat was hidden), which is the correct count
**Converged** — no new actionable findings after the iteration-5 deferrals.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | ios/KosmosUITests/DuoFoldUITests.swift:15 | BRANCH | listRow read a gone composer | FIXED | 529695efe7 |
| 2 | 1 | WARNING | ios/Kosmos/ChatView.swift:533 | BRANCH | one value for two chats | FIXED | 529695efe7 |
| 3 | 2 | WARNING | ios/Kosmos/ChatView.swift:569 | BRANCH | no test for the $0 fix | FIXED | bf9c8d7f5a |
| 4 | 3 | WARNING | ios/Kosmos/BoardClient.swift:234 | BRANCH | publish redraws hierarchy | DEFERRED | already publishes every 5 s |
| 5 | V | BLOCKER | engine/needsyouack-8024.test.js:133 | BRANCH | final-validation: pinned guard line | FIXED | 7e7ada518e |
| 6 | 5 | WARNING | ios/Kosmos/BoardLogic.swift:796 | BRANCH | hidden even if seen failed | DEFERRED | replies on screen are read |
| 7 | 5 | WARNING | ios/KosmosUITests/DuoFoldUITests.swift:9 | BRANCH | stand-in, not real Duo | DEFERRED | weakest premise, stated on card |
| 8 | 5 | WARNING | ios/Kosmos/ChatView.swift:572 | BRANCH | blink under the info page | DEFERRED | shows only unseen replies |

### NITs (non-blocking, across all iterations)
- No UI test reads the Agents tab badge (logic test only) (iteration 2)
- A row just left can show an already-read count for up to one read (iterations 2 and 4)
- forgetChats does not clear chatsShown; no path found that skips onDisappear (iterations 2 and 4)
- client.chatOnScreen shares a name with PushNotificationManager.chatOnScreen (iteration 4)
- Today's badge is the Mac's total while its rows leave out the open chat's replies (iteration 3)
- The node test's hook regex stops at the first closing brace; its count control fails loudly (iteration 3)
- listRow's edge could take a 1 pt tolerance (iteration 5)
- The one-argument noticeCount has no app caller now (iteration 5)

### Strengths (across all iterations)
- The @Published willSet diagnosis is right, and passing $0 moves the Mac's cursor on the read that brings the reply
- chatsShown keyed by a per-view UUID is independent of onAppear/onDisappear order
- The UI test can fail without the fix: the sample has no Mac, so only the phone leaving the reply out passes, with Cleo's 3 as a positive control
- Swift reads as compile-correct (overload resolution, memberwise init order, tuple @Published)
