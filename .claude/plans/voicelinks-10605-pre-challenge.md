---
pre_challenge: true
method: challenge-loop
branch: voicelinks-10605
diff_hash: df8be62c1e1b3a12e9ae375a0a07c6896605a7515c98400ea5506f541d4467a3
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T19:03:03Z
iterations: 9
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9
**Converged:** Yes
**Total findings:** 18 actionable (0 BLOCKERs, 16 WARNINGs, 2 CONVENTIONs), plus NITs
**Fixed:** 13 | **Deferred:** 5 | **Asked (awaiting user):** 0

Validation: every iteration's fixes were validated with the repo helper (validations 1 to 9 all PASSED, 0 fail;
final run on this HEAD: 616 pass, 0 fail, hash df8be62c1e1b). iOS sources type-checked for the simulator SDK
(iOS 16 target, 0 errors); LogicTests 3140/3140 and LogicTests/room 1298/1298. Controls were run red for each
behavioural fix (dedupe off, numbering, 3/4 boundary, list-row words off, suffix rule back, cell wiring removed,
address names off).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs
**Self-generated:** 0
- [WARNING] ios/Kosmos/ChatView.swift - the list sheet hung on the row would close when a lazy row is rebuilt --> FIXED (925ac71ec4: MessageLinksHost owned by the chat)
- [WARNING] ios/Kosmos/ChatView.swift - the 3/4 boundary lived in the view, untested --> FIXED (925ac71ec4: Board.linkActionsAsList, tested)
- [WARNING] ios/Kosmos/ChatView.swift - the link opened while the sheet was still dismissing --> FIXED (925ac71ec4: opens in onDismiss)
- [WARNING] ios/Kosmos/ChatView.swift - unused openURL left behind --> FIXED (925ac71ec4)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION
**Self-generated:** 1
- [WARNING] ios/KosmosUITests - no UI test performs the new action --> DEFERRED: XCUITest has no public API to list or perform custom accessibility actions; recorded in the plan for a device VoiceOver check (ready-to-test)
- [WARNING] ios/Kosmos/ChatView.swift - action order is unmeasured --> DEFERRED: same reason, in the plan
- [CONVENTION] ios/Kosmos/ChatView.swift - comment claimed more than the code does --> FIXED (128f0b855e)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION
**Self-generated:** 0
- [WARNING] ios/Kosmos/ChatView.swift - the list could open behind the keyboard --> FIXED (a7b0affccd: resigns first responder first, as #7530)
- [CONVENTION] ios/Kosmos/ChatView.swift - the two hosts must be applied together, unstated --> FIXED (a7b0affccd)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING (plus 1 duplicate of the deferred device check)
**Self-generated:** 0
- [WARNING] ios/Kosmos/BoardLogic.swift - list rows to one site told apart only by number --> FIXED (7f28d7e517: rows say the link's words, numbered)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING (plus 1 duplicate; 1 checked and not real)
**Self-generated:** 1
- [WARNING] ios/Kosmos/BoardLogic.swift - words that only end the address were treated as a bare address --> FIXED (0172575b09: compare the normalised address exactly)
- [WARNING] ios/Kosmos/ChatView.swift - file names could become links on a pending bubble --> DEFERRED: wordsShown returns the typed text, or nothing when the text is only the file names (read at BoardLogic.swift wordsShown)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs
**Self-generated:** 1
- [WARNING] ios/LogicTests - the wiring (host, hosted-cell value, both bubbles) had no check --> FIXED (9a51853ff2: source checks in LogicTests/room, control red)
- [WARNING] ios/Kosmos/ChatView.swift - Reply first pushed a single link behind eight actions --> FIXED (9a51853ff2: links first again; past three it is one action)
- [WARNING] ios/Kosmos/BoardLogic.swift - bare addresses on one site named alike --> FIXED (9a51853ff2: Board.linkPlace, site and path)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs (plus 1 duplicate of the device check)
**Self-generated:** 1
- [WARNING] .claude/plans/voicelinks-10605.md - "finished looks like" still said Reply first --> FIXED (bd516d38e0)
- [WARNING] ios/Kosmos/ChatView.swift - focus after the list closes is unmeasured --> DEFERRED: only a device shows it; added to the plan's device VoiceOver check (bd516d38e0)

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING (plus 1 duplicate of the device check)
**Self-generated:** 1
- [WARNING] .claude/plans/voicelinks-10605.md - pending bubble order (Delete first) not stated --> FIXED (60d7fecded: plan states Delete stays first; stale comment fixed)

#### Iteration 9
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs after dedup, 0 CONVENTIONs
**Self-generated:** 0
- [WARNING] MessageLinkActions untested --> duplicate of the deferred device check (iteration 2)
- [WARNING] two sheets during a dismiss --> DEFERRED: the open list covers the chat, so the long-press sheet cannot be raised while it shows; a press inside the dismiss animation is the race the existing long-press sheet already has with any other sheet
- [WARNING] listName fallback never fires --> reviewer's own words "dead defensive code, not a defect"; harmless guard, kept
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ChatView.swift | BRANCH | sheet on the row | FIXED | 925ac71ec4 |
| 2 | 1 | WARNING | ChatView.swift | BRANCH | boundary untested | FIXED | 925ac71ec4 |
| 3 | 1 | WARNING | ChatView.swift | BRANCH | link opens during dismiss | FIXED | 925ac71ec4 |
| 4 | 1 | WARNING | ChatView.swift | BRANCH | unused openURL | FIXED | 925ac71ec4 |
| 5 | 2 | WARNING | KosmosUITests | BRANCH | no UI test of the action | DEFERRED | XCUITest cannot; device check |
| 6 | 2 | WARNING | ChatView.swift | BRANCH | action order unmeasured | DEFERRED | device check |
| 7 | 2 | CONVENTION | ChatView.swift | SELF | comment over-claimed | FIXED | 128f0b855e |
| 8 | 3 | WARNING | ChatView.swift | BRANCH | keyboard over the list | FIXED | a7b0affccd |
| 9 | 3 | CONVENTION | ChatView.swift | BRANCH | hosts pairing unstated | FIXED | a7b0affccd |
| 10 | 4 | WARNING | BoardLogic.swift | BRANCH | rows told apart by number only | FIXED | 7f28d7e517 |
| 11 | 5 | WARNING | BoardLogic.swift | SELF | suffix treated as bare | FIXED | 0172575b09 |
| 12 | 5 | WARNING | ChatView.swift | BRANCH | file names as links | DEFERRED | wordsShown excludes them |
| 13 | 6 | WARNING | LogicTests | BRANCH | wiring unchecked | FIXED | 9a51853ff2 |
| 14 | 6 | WARNING | ChatView.swift | SELF | Reply-first order cost | FIXED | 9a51853ff2 |
| 15 | 6 | WARNING | BoardLogic.swift | BRANCH | bare rows alike | FIXED | 9a51853ff2 |
| 16 | 7 | WARNING | plan | SELF | plan said Reply first | FIXED | bd516d38e0 |
| 17 | 7 | WARNING | ChatView.swift | BRANCH | focus after close | DEFERRED | device check |
| 18 | 8 | WARNING | plan | SELF | pending order unstated | FIXED | 60d7fecded |
| 19 | 9 | WARNING | ChatView.swift | BRANCH | two sheets in a dismiss | DEFERRED | cannot open both; existing race |

### NITs (non-blocking, across all iterations)
- [NIT] Board.messageLinks now only used by tests (iterations 6, 8, 9)
- [NIT] preview card row is the only unnumbered list row (iterations 4, 7, 8)
- [NIT] listName built for every link even below the cap (iterations 7, 8)
- [NIT] row hint reads the full URL including any query (iteration 8)
- [NIT] room source checks are substring-based and indentation-sensitive (iterations 7, 8, 9)
- [NIT] "Done" uses .cancellationAction placement (iteration 6)

### Strengths (across all iterations)
- Choice logic moved into Board.messageLinkChoices, tested on the Mac with controls (every iteration)
- The list belongs to the chat and is carried into UIKit-hosted cells like openMessageActions (iterations 1, 4, 6, 8, 9)
- Missing host fails soft to one action per link, never to none (iterations 4, 5, 6)
- 0 to 3 links keep exactly their old action names; a control pins it (iterations 4, 8, 9)
- Sending and failed bubbles now offer their links (iterations 5, 6, 9)
- The plan names its weakest premise: not yet seen with VoiceOver on a device (iterations 4, 6, 8)
