---
pre_challenge: true
method: challenge-loop
branch: rate-10691
diff_hash: e59df455f731de8a6b8eccaaee27c10c0ab220e01cc6eecd7d90554393609cc3
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T00:33:31Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped by Splinter's standing usage rule (reviews stop at 8 rounds unless a BLOCKER is open; past 8, WARNINGs go to a follow-up card). No BLOCKER was open after round 8. Round 8's remaining WARNING and CONVENTION are on kosmos#10703; its other WARNING was plan prose and is in the plan.
**Total findings:** 24 actionable (1 BLOCKER, 20 WARNINGs, 3 CONVENTIONs) and 25 NITs, across all eight rounds
**Fixed:** 20 | **Deferred:** 2 | **Moved to follow-up card (kosmos#10703):** 2 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] ios/Kosmos/AgentsView.swift:284 - a list marked not updating counted as an error; every return marks it so --> FIXED (faa20b5996)
- [WARNING] ios/Kosmos/ReviewAsk.swift:79 - the settle timer was never re-armed when a cover ended --> FIXED (faa20b5996)
- [WARNING] ios/Kosmos/ReviewAsk.swift:83 - listUpFor counted from the list calming, not from the cover ending --> FIXED (faa20b5996)
- [WARNING] .claude/plans/rate-10691.md:30 - plan and code disagreed on what counts as an error --> FIXED (faa20b5996)
- [NIT] ReviewAskLogic.swift:62 - a downgrade counts as a new version
- [NIT] ContentView.swift - settingUp and connectionFailed not seeded at launch (taken in round 6 and 7)
- [NIT] ReviewAskUITests.swift - sleep(8) fixed wait

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/Kosmos/ReviewAsk.swift:79 - a background dropped the list's ask and nothing handed it back on return --> FIXED (20f1781528)
- [WARNING] ios/KosmosUITests/ReviewAskUITests.swift:20 - the 4th-open control could pass on a list that never showed --> FIXED (20f1781528, waits for the sample agent Cleo)
- [NIT] AgentsView.swift:468 - comment above the wrong property --> fixed in 20f1781528

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/Kosmos/ReviewAsk.swift:61 - the ask could fire while the scene was inactive and be spent for nothing --> FIXED (4a5e67972c)
- [WARNING] ios/Kosmos/AgentsView.swift:256 - a list going away might leave its ask stored --> FIXED (4a5e67972c, cleared in onDisappear)
- [WARNING] ios/Kosmos/ReviewAsk.swift:1 - CallKit linking risks App Review rejection for China --> FIXED (4a5e67972c, CallKit dropped; trade recorded in the plan)
- [NIT] sawError doc comment named the stale list --> fixed in 4a5e67972c
- [NIT] two onChange(of: isUnlocked) --> folded in 4a5e67972c

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/ReviewAsk.swift:79 - the plan should say the ask is spent whether or not Apple shows the sheet --> FIXED (6f60837abf)
- [WARNING] ios/Kosmos/ReviewAskLogic.swift:70 - any decode failure reset the record and could ask again --> FIXED (6f60837abf, tolerant decoder; test with a mutant that fails it)
- [WARNING] ios/Kosmos/ReviewAsk.swift:62 - an error before the cold start was counted landed on the previous open --> FIXED (6f60837abf)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/Kosmos/ReviewAsk.swift:72 - a saved leftAt could count one launch twice --> FIXED (a92be76f8c, processStarted; tested both orders with a control)
- [WARNING] ios/Kosmos/AgentsView.swift:286 - board failures seen only on the Agents tab --> FIXED (a92be76f8c, watched from ContentView)
- [NIT] iPad two panes not in the plan --> added in a92be76f8c

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 2 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/Kosmos/ContentView.swift:632 - a failure already present at launch was never seen --> FIXED (863df05ff3)
- [WARNING] ios/Kosmos/ReviewAsk.swift - an uncounted return can ask once the count is due --> FIXED in the plan (863df05ff3): intended, per the card
- [WARNING] ios/Kosmos/ReviewAsk.swift:init - a seeded Debug run overwrote the real record --> FIXED (863df05ff3, then 7946f38190 moved it to its own key after the privacy-manifest guard refused a UserDefaults suite)
- [CONVENTION] .claude/plans/rate-10691.md - plan name has no timestamp --> DEFERRED: 4484 of 5031 plans in this repo are named <branch>.md
- [CONVENTION] ios/Kosmos/ReviewAsk.swift - no Mac test of the asker's wiring --> DEFERRED: the rules live in the tested struct; the wiring is UIKit and its main path is in the UI test

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above
- [WARNING] ios/Kosmos/ReviewAsk.swift:26 - inFront not seeded from the launch scene phase --> FIXED (e671189f08)
- [WARNING] ios/Kosmos/ContentView.swift:630 - a board still failing across a counted return did not mark the open --> FIXED (e671189f08)
- [NIT] fresh sign-in cover, settingUp seed, error-then-short-return test --> taken in e671189f08
- [NIT] listUpFor always at least settle in the app --> left: the logic guard stays for any later caller

#### Iteration 8 (last, whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] ios/Kosmos/ReviewAsk.swift:48 - keyboardUp can stay set across a background --> MOVED to kosmos#10703 (8-round rule)
- [WARNING] ios/Kosmos/ContentView.swift:670 - a brief failure on a counted return spends that open --> FIXED in the plan (9931b01c5f, plan prose only)
- [CONVENTION] ios/Kosmos/ContentView.swift:81 - two properties between the startTab comment and its declaration --> MOVED to kosmos#10703
- Only .claude/plans/ changed after the head this round read (e671189f08).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | AgentsView.swift:284 | BRANCH | stale list counted as error | FIXED | faa20b5996 |
| 2 | 1 | WARNING | ReviewAsk.swift:79 | BRANCH | timer not re-armed after a cover | FIXED | faa20b5996 |
| 3 | 1 | WARNING | ReviewAsk.swift:83 | BRANCH | settle measured from the wrong moment | FIXED | faa20b5996 |
| 4 | 1 | WARNING | rate-10691.md:30 | BRANCH | plan and code disagreed | FIXED | faa20b5996 |
| 5 | 2 | WARNING | ReviewAsk.swift:79 | SELF | background dropped the ask | FIXED | 20f1781528 |
| 6 | 2 | WARNING | ReviewAskUITests.swift:20 | BRANCH | control could pass on no list | FIXED | 20f1781528 |
| 7 | 3 | WARNING | ReviewAsk.swift:61 | SELF | ask spent while inactive | FIXED | 4a5e67972c |
| 8 | 3 | WARNING | AgentsView.swift:256 | BRANCH | ask outlived the list | FIXED | 4a5e67972c |
| 9 | 3 | WARNING | ReviewAsk.swift:1 | BRANCH | CallKit and the China storefront | FIXED | 4a5e67972c |
| 10 | 4 | WARNING | ReviewAsk.swift:79 | BRANCH | ask spent even with no sheet: say so | FIXED | 6f60837abf |
| 11 | 4 | WARNING | ReviewAskLogic.swift:70 | BRANCH | decode failure re-asks | FIXED | 6f60837abf |
| 12 | 4 | WARNING | ReviewAsk.swift:62 | BRANCH | error before launch lands on the old open | FIXED | 6f60837abf |
| 13 | 5 | WARNING | ReviewAsk.swift:72 | SELF | one launch counted twice | FIXED | a92be76f8c |
| 14 | 5 | WARNING | AgentsView.swift:286 | BRANCH | failures seen only on one tab | FIXED | a92be76f8c |
| 15 | 6 | WARNING | ContentView.swift:632 | SELF | failure present at launch missed | FIXED | 863df05ff3 |
| 16 | 6 | WARNING | ReviewAsk.swift | BRANCH | uncounted return can ask | FIXED | 863df05ff3 (plan) |
| 17 | 6 | WARNING | ReviewAsk.swift:init | BRANCH | seeded run overwrote the record | FIXED | 863df05ff3, 7946f38190 |
| 18 | 6 | CONVENTION | rate-10691.md | BRANCH | plan name without timestamp | DEFERRED | repo practice is <branch>.md |
| 19 | 6 | CONVENTION | ReviewAsk.swift | BRANCH | no Mac test of the wiring | DEFERRED | rules tested in the struct |
| 20 | 7 | WARNING | ReviewAsk.swift:26 | SELF | inFront not seeded | FIXED | e671189f08 |
| 21 | 7 | WARNING | ContentView.swift:630 | SELF | failing across a counted return | FIXED | e671189f08 |
| 22 | 8 | WARNING | ReviewAsk.swift:48 | BRANCH | keyboard flag across a background | MOVED | kosmos#10703 |
| 23 | 8 | WARNING | ContentView.swift:670 | SELF | brief failure spends an open | FIXED | 9931b01c5f (plan) |
| 24 | 8 | CONVENTION | ContentView.swift:81 | SELF | properties split a comment | MOVED | kosmos#10703 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- ReviewAskLogic.swift: a downgrade counts as a new version (iteration 1)
- ReviewAskUITests.swift: sleep(8) fixed wait in the control (iteration 1)
- ReviewAsk.swift: listUpFor is always at least the settle time in the app (iterations 3, 7, 8)
- ReviewAsk.swift: the 0.1 s margin is unnamed; observers never removed on a singleton (iteration 6)
- ReviewAsk.swift: no log line when a Debug run with a KOSMOS_ setting turns the ask off (iteration 8, on #10703)

### Strengths (across all iterations)
- The rules sit in a Foundation-only struct run on a Mac in CI, every refusal beside a calm control, boundaries tested on both sides
- Apple's own requestReview only, never a screen of our own (guideline 5.6.1)
- The Debug off switch keeps Apple's sheet away from other UI tests; the seed has its own key
- The tolerant decoder keeps askedAt across app versions, tested with a mutant

Rebased 2026-12-12T21:51:12Z onto main da3b52ee02: the 534 changed lines are identical (cmp) to the reviewed ones; only diff context moved, so the hash was restamped.

#### Iteration 9 (sonnet, the f253383bc6 fix alone, 2026-12-12T22:30:37Z)
CI's switched Release build (KOSMOS_STORE_SHOTS) failed: reviewSettingUp and reviewFailing sat inside that #if's #else. f253383bc6 moves them above it. Measured on this Mac: the switched Release build succeeds and check-no-shots-flag.sh fails on it (VERDICT: FAIL, the found-it line present), as CI requires. Blind round on the commit: 0 BLOCKER, 0 WARNING, 1 NIT kept (the new comment's wording reads awkwardly; it is accurate, and #6262 is the card check-no-shots-flag.sh names). The reviewer also confirmed every other symbol the branch added compiles in all four configurations.
