---
pre_challenge: true
method: challenge-loop
branch: boardrotate-11678
diff_hash: 47f925ba96284334b550233caf14051e5144a3ec5088cdfd9a256ebc95fb1ab6
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T03:00:29Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9 (8 review rounds, then one fresh blind reader)
**Converged:** No. Stopped at the fleet's 8-round review cap (Liu Kang m9732: at most 8 rounds, open warnings onto
the card, then ONE fresh blind reader, then the PR; only an open BLOCKER extends). No round found a BLOCKER. The fresh
reader's warning was fixed (7c41026) and has had no further round; the PR says so.
**Total findings (actionable):** 0 BLOCKERs, 14 WARNINGs, 11 CONVENTIONs, plus NITs
**Fixed:** 23 | **Deferred:** 2 | **Asked (awaiting user):** 0

Origin: every entry below is recorded BRANCH (the fail-safe). The per-finding blame lookup of 6c-bis was not run as a
separate step; several fixes were to this loop's own comments and were made by deleting or narrowing the claim.

Validation on the final head 7c41026: Android unit tests 1178, 0 failures (102 result files, all fresh); the Node
suite and subdir audit through validation_log_run_or_skip: rc 0, audit rc 0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] android/app/src/debug/AndroidManifest.xml — the themed debug fixtures still recreated on a rotation --> FIXED (a7b599b)
- [WARNING] android/README.md:119 — rotation lines described a recreation --> FIXED (a7b599b)
- [NIT] comments calling a rotation a recreation, SweepDots wording, a test message, a private helper --> fixed (a7b599b)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] android/app/src/main/java/io/kosmos/app/agents/AgentsHost.kt:120 — comment said a rotation saves nothing --> FIXED (e99832a)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 2 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] android/app/src/main/java/io/kosmos/app/chat/ChatScreen.kt — the chat did not follow a reader at the end when a rotation changed the width (measured: the narrow case failed before) --> FIXED (81b0b67)
- [WARNING] android/README.md:119 — still inaccurate after iteration 1 --> FIXED (81b0b67)
- [CONVENTION] android/app/src/debug/java/io/kosmos/app/chat/ChatFixtureActivity.kt:231 and :344 — stale rotation comments --> FIXED (81b0b67)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] popups and menus open during a rotation may not re-anchor --> FIXED by measurement: seen on the emulator, a menu moves with its bubble, one whose bubble leaves the screen closes (plan, 28801ac)
- [WARNING] ChatRotateFollowTest portrait case is a smoke test only --> FIXED (78bdae3 note; real lag tests in 28801ac)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 6 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] ChatScreen.kt — the screen width (a bubble's widest) can change a frame after the list, unfollowed (measured: the screen-width-only test failed before) --> FIXED (28801ac)
- [WARNING] ChatRotateFollowTest never changed the configuration --> FIXED (28801ac, rewritten)
- [CONVENTION] ChatScreen, ChatHost, NativeSignInScreen comments --> FIXED (28801ac)
- [NIT] evidence scripts that rotate no longer reach saved state --> noted in them (28801ac)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 new WARNINGs (one re-raise of iteration 5's, confirmed resolved), 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [NIT] ChatScreen.kt "a frame after" claim; MainActivity.kt:185 wording --> fixed (2f0d54c; the claim deleted)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 6 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] ChatScreen.kt — the edges of the width follow were reasoned, not pinned --> FIXED (8457052: a test pins the one-message-short edge; its control, the width watch removed, left the reader in place)
- [CONVENTION] NativeSignInTest, SignInFlightTest, GifPreviewKeptTest, PushLogicTest, ChatFixtureActivity, ChatScreen comments --> FIXED (8457052)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] ChatScreen.kt — a follow refused by a drag at the instant of a rotation is not forced --> DEFERRED: the person's own scroll wins by design; 7c41026 also lets the next resize frame try again
- [WARNING] ChatScreen.kt:281 — the time format rebuilt on every rotation --> FIXED (6ac0923, keyed on the languages)

#### Iteration 9 (fresh blind reader after the cap)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] ChatScreen.kt:908 — between a rotation's two sizes a reader a few messages up read as at the end and was followed (measured: positions 25 and 26 moved) --> FIXED (7c41026: a resize frame keeps the earlier reading)
- [WARNING] ChatRotateFollowTest — no test for that case --> FIXED (7c41026, position 25; failed before the fix)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | android/app/src/debug/AndroidManifest.xml | BRANCH | fixtures recreated on rotation | FIXED | a7b599b |
| 2 | 1 | WARNING | android/README.md:119 | BRANCH | rotation lines | FIXED | a7b599b |
| 3 | 2 | WARNING | AgentsHost.kt:120 | BRANCH | rotation comment | FIXED | e99832a |
| 4 | 3 | WARNING | ChatScreen.kt | BRANCH | no follow on width change | FIXED | 81b0b67 |
| 5 | 3 | WARNING | android/README.md:119 | BRANCH | still inaccurate | FIXED | 81b0b67 |
| 6 | 3 | CONVENTION | ChatFixtureActivity.kt:231,344 | BRANCH | stale comments | FIXED | 81b0b67 |
| 7 | 4 | WARNING | ChatScreen.kt | BRANCH | menus through a rotation | FIXED | seen on emulator, 28801ac |
| 8 | 4 | WARNING | ChatRotateFollowTest.kt | BRANCH | smoke test only | FIXED | 28801ac |
| 9 | 5 | WARNING | ChatScreen.kt | BRANCH | screen width a frame later | FIXED | 28801ac |
| 10 | 5 | WARNING | ChatRotateFollowTest.kt | BRANCH | configuration never changed | FIXED | 28801ac |
| 11 | 5 | CONVENTION | ChatScreen/ChatHost/NativeSignInScreen | BRANCH | rotation wording | FIXED | 28801ac |
| 12 | 7 | WARNING | ChatScreen.kt | BRANCH | edges unpinned | FIXED | 8457052 |
| 13 | 7 | CONVENTION | six test and fixture files | BRANCH | rotation wording | FIXED | 8457052 |
| 14 | 8 | WARNING | ChatScreen.kt | BRANCH | refused follow at rotation | DEFERRED | person's scroll wins; on the card |
| 15 | 8 | WARNING | ChatScreen.kt:281 | BRANCH | time format rebuilt | FIXED | 6ac0923 |
| 16 | 9 | WARNING | ChatScreen.kt:908 | BRANCH | few-up reader followed | FIXED | 7c41026 |
| 17 | 9 | WARNING | ChatRotateFollowTest.kt | BRANCH | no test for it | FIXED | 7c41026 |
| 18 | 8 | NIT-as-scope | AndroidManifest.xml | BRANCH | light/dark half not fixed | DEFERRED | by design (bars and page look read at creation); stated on the card and PR |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] ChatRotateFollowTest aReaderPartWayUpIsNotMoved asserts only that the newest is absent (iterations 4, 6, 8)
- [NIT] evidence scripts still rotate; a light/dark switch would reach the restore path (iterations 6, 8)
- [NIT] a few remaining comments say a rotation keeps something, still true (iteration 8)
- [NIT] the portrait test also passes without the width watch; its doc says so (iteration 9)

### Strengths (across all iterations)
- The configChanges set is minimal; uiMode, fontScale, density and locale stay on recreation so the themed bars stay right (iterations 6 to 9)
- ActivityConfigTest pins the exact set from the real manifests, discovers themed fixtures, and has a control (iterations 3 to 9)
- ChatRotateFollowTest uses native graphics and sends the two sizes a frame apart; each fix's test failed before it (iterations 7 to 9)
