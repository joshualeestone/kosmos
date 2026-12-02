---
pre_challenge: true
method: challenge-loop
branch: listswitch-9697
diff_hash: 10af11d02ac6e5b45b1f0553f7b39d0719a240de57b8da93ee8ccf1e42718eca
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T15:02:22Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes
**Total findings:** 37 (1 BLOCKER, 14 WARNINGs, 1 CONVENTION, 21 NITs)
**Fixed:** 13 actionable plus 6 NITs | **Deferred:** 2 WARNINGs (documented) plus the remaining NITs | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/Kosmos/ChatView.swift - the report was marked sent before the board answered --> FIXED (1b49f9594b: marked done only on success)
- [WARNING] ios/Kosmos/KosmosApp.swift - the value was read at the first chat, after a Settings change could move it --> FIXED (1b49f9594b: captured at launch)
- [NIT] engine/listswitch.js - header wording
- [NIT] server.listswitch-9697.test.js - test name covers two behaviours

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 (the success rule from iteration 1)
- [WARNING] ios/Kosmos/ChatView.swift - a refusal was retried forever --> FIXED (36013bd0f6: retried only on no answer or 5xx)
- [WARNING] ios/Kosmos/BoardLogic.swift - a report could carry a value read after launch --> FIXED (36013bd0f6: only values captured at launch)
- [NIT] engine/listswitch.js - pruning comment
- [NIT] plan wording

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] design - a board-side comparison across two builds' reports cannot tell a loss from no change (a mid-run change never reaches the board; a first report can come from a later run) --> FIXED (0f907bc293: redesign, the phone compares against its own note)
- [NIT] ChatView statics main-actor only
- [NIT] onChange single-parameter form (iOS 16 target, fine)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 3 (all in the iteration 3 redesign)
- [WARNING] ios/Kosmos/BoardLogic.swift listSwitchChanged - a Settings change in a run begun before the first unlock cancelled the build's report --> FIXED (f9077b4638: the note moves only once it names this build)
- [WARNING] ios/Kosmos/BoardLogic.swift listSwitchLaunch - a newer build replaces an older undelivered report silently --> DEFERRED as designed, comment added (f9077b4638): only the latest update is in question
- [WARNING] ios/Kosmos/BoardLogic.swift listSwitchRetry - 408 and 429 treated as final --> FIXED (f9077b4638)
- [WARNING] coverage - the first build carrying the note reports prev none --> DEFERRED, inherent; stated in the plan (f9077b4638) and to be stated on the card and PR
- [NIT] engine/listswitch.js read - partially damaged entries dropped (same as engine/chatopens.js)
- [NIT] SettingsView onChange deprecated from iOS 17
- [NIT] ChatView statics comment

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 (the retry rule)
- [WARNING] ios/Kosmos/BoardLogic.swift - a 401 while the Mac starts, or an older board's 404, erased the report for good --> FIXED (905eef56cd: Board.listSwitchOutcome; only a 2xx or a 400 forgets; 403/404 keep it for a later run)
- [WARNING] ios/LogicTests/main.swift - a test name described behaviour the code did not have --> FIXED (905eef56cd)
- [NIT] plan vs code retry wording --> FIXED (905eef56cd)
- [NIT] same-build reinstall shows only as reports above 1 --> FIXED (plan, 905eef56cd)
- [NIT] a malformed note value passed through as prev --> FIXED (905eef56cd: reads as none)

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 (the outcome rule)
- [WARNING] ios/Kosmos/BoardLogic.swift listSwitchOutcome - a 2xx gate sign-in page counted as delivered --> FIXED (326bc9a1f3: delivered only on a 2xx JSON answer; the board test pins its answer as JSON)
- [NIT] NOTE wording of first.at --> FIXED (326bc9a1f3)
- [NIT] rare false lost-on after a pre-unlock change --> FIXED (plan and NOTE, 326bc9a1f3)
- [NIT] one Mac per report --> FIXED (plan, 326bc9a1f3)
- [NIT] the ChatView send state machine has no test (view code)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 1 CONVENTION, 3 NITs (one WARNING raised was the iteration 4 coverage deferral again, deduplicated)
**Self-generated:** 0
- [CONVENTION] plan file present and aligned (no action)
- [NIT] read drops partially damaged entries (duplicate)
- [NIT] engine header run-on paragraph
- [NIT] test name covers two behaviours (duplicate)
**Converged** - no new actionable findings. 6j final validation then ran.

#### Iteration 8 (6j final validation, then a review)
**Reviewer model:** opus
**New findings:** 1 BLOCKER (final validation), 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 (the BLOCKER: this branch's init change)
- [BLOCKER] final-validation: ios.fresh-install-9471.test.js read the app init on one line only and failed on the two-step init --> FIXED (2bcf45dbe6: reads the whole init, still pins its exact content; control moving the capture outside FreshInstall.run() fails it). ios.privacy-manifest-7352 also failed only because the local ios/build output folder was present; removed, not a code change.
- [NIT] no test for a newer build replacing an undelivered report, or a laterRun report going out next run (follows from tested logic)
- [NIT] a 400 from something between phone and board would drop the report
- [NIT] KosmosApp comment wording
- [NIT] the card should say this cannot answer the 78 to 79 update (duplicate of iteration 4)
**Converged** - no new actionable findings. 6j final validation on 2bcf45dbe6: PASSED (587 tests, 0 fail).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/Kosmos/ChatView.swift | BRANCH | Marked sent before answer | FIXED | 1b49f9594b |
| 2 | 1 | WARNING | ios/Kosmos/KosmosApp.swift | BRANCH | Value read late | FIXED | 1b49f9594b |
| 3 | 2 | WARNING | ios/Kosmos/ChatView.swift | SELF | Refusal retried forever | FIXED | 36013bd0f6 |
| 4 | 2 | WARNING | ios/Kosmos/BoardLogic.swift | BRANCH | Value not from launch | FIXED | 36013bd0f6 |
| 5 | 3 | BLOCKER | design | BRANCH | Board-side comparison cannot answer | FIXED | 0f907bc293 |
| 6 | 4 | WARNING | ios/Kosmos/BoardLogic.swift | SELF | Pre-unlock change cancels report | FIXED | f9077b4638 |
| 7 | 4 | WARNING | ios/Kosmos/BoardLogic.swift | SELF | Newer build replaces pending | DEFERRED | By design, commented |
| 8 | 4 | WARNING | ios/Kosmos/BoardLogic.swift | SELF | 408/429 final | FIXED | f9077b4638 |
| 9 | 4 | WARNING | coverage | BRANCH | First note build reports prev none | DEFERRED | Inherent, documented |
| 10 | 5 | WARNING | ios/Kosmos/BoardLogic.swift | SELF | 401/404 erase report | FIXED | 905eef56cd |
| 11 | 5 | WARNING | ios/LogicTests/main.swift | SELF | Test name wrong | FIXED | 905eef56cd |
| 12 | 6 | WARNING | ios/Kosmos/BoardLogic.swift | SELF | 2xx sign-in page delivered | FIXED | 326bc9a1f3 |
| 13 | 8 | BLOCKER | final-validation | SELF | fresh-install init test single-line | FIXED | 2bcf45dbe6 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] read drops partially damaged entries, as engine/chatopens.js does (iterations 4, 7)
- [NIT] ChatView send state machine untested (view code) (iteration 6)
- [NIT] a 400 from a middlebox would drop the report (iteration 8)
- [NIT] engine header and KosmosApp comment wording (iterations 7, 8)
- [NIT] test name covers two behaviours (iterations 1, 7)
- [NIT] onChange single-parameter form, fine for the iOS 16 target (iterations 3, 4)

### Strengths (across all iterations)
- The comparison is made on the phone against its own note, so a mid-run change and a later-run first report both work (iterations 4 to 8)
- The route mirrors /api/phone/chat-open: agent token refused twice, 4096-byte body, fixed vocabulary, unreadable file never overwritten (iterations 4 to 8)
- Tests fail on the wrong behaviour: pruning by first report, replacing the first report, private text kept, a capture outside FreshInstall.run() (iterations 6 to 8)
