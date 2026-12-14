---
pre_challenge: true
method: challenge-loop
branch: agents-8046
diff_hash: 4f433a39f68d4626d178209db92b0ff1cf3935c1f3a7f7a937dceb07c3d251f8
validation: passed (Android unit suite after the #10041 merge: 385 tests, 0 failures; see the iteration 10 section)
subdir_audit: passed
timestamp: 2026-12-06T01:04:33Z
iterations: 10
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. The loop stopped at the round cap after iteration 8 with no BLOCKER open. The cap is Splinter's standing usage rule (2026-10-22, restated in Fleet Builders m510 on 2026-10-26): a review loop ends at 8 rounds unless a BLOCKER is open. The same rule ended push-8046's loop (its proof on origin/push-8046). Iteration 8 still found 2 WARNINGs: one was fixed in c0aaa37828 and one is deferred to the device check. A 9th blind pass was not run, so convergence is not claimed.
**Total findings:** 31 (1 BLOCKER, 25 WARNINGs, 5 CONVENTIONs, plus NITs per round)
**Fixed:** 26 | **Deferred:** 5 | **Asked (awaiting user):** 0

**Diff reviewed:** `d3b4c5c41e...HEAD`, the branch's own change over its stacked base `allowlist-8046`. The hash above uses `origin/main...HEAD` as the skill requires.

**Validation (6g after every round, and 6j):** `./gradlew --no-daemon :app:testDebugUnitTest :app:assembleDebug` ran through the shared heavy queue with JAVA_HOME (openjdk 21) and ANDROID_SDK_ROOT set. The result was read from the exit code and the result XML, never from the log text. Final run at c0aaa37828: EXIT=0, 290 tests, 0 failures, 0 errors, across 29 classes. No source file is newer than the APK, and the tree is clean. The repo's own validation helper picks the TypeScript stack, because the repo root has a package.json. This diff changes only files under `android/` and this plan, so that suite would not test anything here and was not run.

### Post-merge round (iteration 9, 2026-12-05)

The branch merged android-shell-8046 (#9814 squash, native push) at 48c7b43227 and ported the push wiring into the Agents code. That merge is new code, so one more blind round reviewed `6b18263d70..48c7b43227 -- android/` plus the remerge diff.
- 0 BLOCKERs. Nothing from either parent was lost in the resolution; threading, exported components and the fresh-start tap path were checked and found correct.
- [WARNING] MainActivity.kt: a restored push tap reopened its page over the Agents list on every rotation --> FIXED (722a6ca87a, only the tap count survives a recreation)
- [NIT] AgentsTabTest.kt: the hand-back case did not assert its own setup --> FIXED (722a6ca87a)
- [NIT] no test of the MainActivity to BoardHost tap wiring --> DEFERRED to the device check
- [NIT] a Close bar can show with no list behind it on a cold start from a tap (cosmetic) --> DEFERRED
- Pre-existing in both parents, out of this branch's scope: nothing asks for POST_NOTIFICATIONS on Android 13+, FirebasePush.stop is never called, the web sign-in path never starts push.

Validation: `./gradlew --no-daemon testDebugUnitTest` through the heavy queue with JAVA_HOME (openjdk 21) and ANDROID_HOME set, at 722a6ca87a: EXIT=0, 312 tests, 0 failures, 0 errors, read from the result XML written at 12:03 CST. The round cap rule above still applies, so convergence is not claimed; no BLOCKER is open.

### Merge of #10090 (attach), 2026-12-05 15:58 CST

android-shell-8046 gained #10090 (attach). The merge conflicted in MainActivity only; the resolution keeps the agents layout and adds attach's single `webChromeClient = chromeClient` assignment, the same line #10090's own review covered. Checked by hand that attach's MainActivity changes are exactly the import, the remembered client and that line. Independent review of #10042 by Raiden at 8a4193c625: no BLOCKER or WARNING. Validation after the merge: 332 unit tests, 0 failures, assembleDebug green.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, NITs
**Self-generated:** 0 (no loop commit existed yet)
- [WARNING] MainActivity.kt ~248: the gate page was covered or reloaded when any main-frame load set the Mac --> FIXED (8960203a2b)
- [WARNING] MainActivity.kt ~228: no BackHandler while a board page was over the list, so Back exited the app --> FIXED (8960203a2b)
- [WARNING] AgentsScreen.kt ~243: picture decode on the main thread during composition --> FIXED (8960203a2b)
- [WARNING] MainActivity.kt ~155: the read loop composition was untested --> FIXED (8960203a2b, AgentsPoller + AgentsPollerTest)
- [CONVENTION] plan ~24: the plan's first-list ordering text was wrong --> FIXED (8960203a2b)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 2 CONVENTIONs, NITs
**Self-generated:** not blame-checked this round
- [WARNING] MainActivity.kt ~230: load failure state never cleared when a page opened over the list --> FIXED (fa85a98024)
- [WARNING] MainActivity.kt ~225: pageSettled ran on failed loads --> FIXED (fa85a98024)
- [WARNING] AgentsPoller.kt:48: every restart flashed "Checking for updates" --> FIXED (fa85a98024)
- [WARNING] BoardHttp.kt ~130: oversized pictures were re-fetched every read --> FIXED (fa85a98024)
- [WARNING] AgentsLogic.kt ~468: cookie validator untested against the gate's token shape --> FIXED (fa85a98024, shared Board.isCookieToken)
- [CONVENTION] MainActivity.kt ~165: Agents wiring belonged outside BoardHost --> FIXED (fa85a98024, AgentsHost.kt)
- [CONVENTION] AgentsScreen ~10: asks for a device pass as a merge gate --> DEFERRED: device checks are tracked on kosmos#8046 before shipping, with the list in the plan

#### Iteration 3
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, NITs
**Self-generated:** 2 (13 and 14 cite lines written by the iteration 2 fix)
- [WARNING] AgentsLogic.kt ~701: closeBoard discarded the failure of a page about to be visible --> FIXED (ad2a167ec0)
- [WARNING] AgentsLogic.kt ~732: the hand-back revealed a stale hidden board page --> FIXED (ad2a167ec0, always reloads)
- [WARNING] AgentsLogic.kt ~589: status 0 counted as a picture miss (iPhone does not) --> FIXED (ad2a167ec0)
- [CONVENTION] android/README.md: no section on the native Agents tab --> FIXED (ad2a167ec0)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** not blame-checked this round
- [WARNING] AgentsHost.kt:19: LocalLifecycleOwner import may not be on the compile classpath --> DEFERRED: a real Gradle build at that commit compiled it (assembleDebug and 279 tests green)
- [WARNING] MainActivity.kt: after a hand-back the list never came back without Close --> FIXED (86219e7724)
- [WARNING] AgentsPoller.kt: send might throw and crash the activity --> DEFERRED: send catches Exception around the read and parse and returns a reply (read in BoardHttp.kt)
- [WARNING] BoardHttp.kt fetchBytes: size-cap branches untested and not named as device-only --> FIXED (86219e7724, docs)

#### Iteration 5
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** 2 (both are prose written by earlier loop rounds; the wrong claims were deleted or replaced by a test-guarded line)
- [WARNING] android/README.md ~81: the Reading bullet contradicted the hand-back bullet --> FIXED (5dfe1ff960)
- [WARNING] plan ~15: the definition of done described the pre-round-3 hand-back --> FIXED (5dfe1ff960)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** not blame-checked this round
- [WARNING] AgentsLogic.kt afterRead: a missing cookie handed back at once, with no 401 grace --> FIXED (6e2a1860d2)
- [WARNING] AgentsPoller.kt: a text/html picture answer counts toward the three misses --> DEFERRED: iPhone parity, deliberate in BoardClient.swift fetchPictures ("the gate's sign-in page, a 5xx ... three times per version")
- [WARNING] MainActivity.kt: a tab press ran the board's tab script on the hand-back sign-in page --> FIXED (6e2a1860d2)

#### Iteration 7
**Reviewer model:** opus (default)
**New findings:** 1 BLOCKER, 2 WARNINGs, 1 CONVENTION, NITs
**Self-generated:** not blame-checked this round
- [BLOCKER] AgentsScreen.kt ~191: a session listed twice crashed the LazyColumn (duplicate key) on the opening tab --> FIXED (3e4e127520, parseAgents keeps the first row)
- [WARNING] AgentsLogic.kt ~733: an in-flight ended read could hand back over a chat the person just opened --> FIXED (3e4e127520)
- [WARNING] AgentsScreen.kt ~178: the banner key could collide with a session name --> FIXED (3e4e127520, rowKey / bannerKey)
- [CONVENTION] BoardHttp.kt ~445: orphaned thrownStatus KDoc --> FIXED (3e4e127520)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, NITs
**Self-generated:** not blame-checked this round
- [WARNING] AgentsPoller.kt ~57: pictures reused the cookie from the start of the read --> FIXED (c0aaa37828, read per request)
- [WARNING] AgentsHost.kt / MainActivity.kt: leaving the Agents tab by another route than a tab press with a page over it --> DEFERRED: needs a device; on the plan's device-check list
**Stopped at the round cap** (see Summary).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | MainActivity.kt ~248 | BRANCH | gate page covered or reloaded | FIXED | 8960203a2b |
| 2 | 1 | WARNING | MainActivity.kt ~228 | BRANCH | Back exited the app | FIXED | 8960203a2b |
| 3 | 1 | WARNING | AgentsScreen.kt ~243 | BRANCH | decode on main thread | FIXED | 8960203a2b |
| 4 | 1 | WARNING | MainActivity.kt ~155 | BRANCH | read loop untested | FIXED | 8960203a2b |
| 5 | 1 | CONVENTION | plan ~24 | BRANCH | ordering text wrong | FIXED | 8960203a2b |
| 6 | 2 | WARNING | MainActivity.kt ~230 | BRANCH | failure state not cleared | FIXED | fa85a98024 |
| 7 | 2 | WARNING | MainActivity.kt ~225 | BRANCH | pageSettled on failed loads | FIXED | fa85a98024 |
| 8 | 2 | WARNING | AgentsPoller.kt:48 | BRANCH | "Checking for updates" flash | FIXED | fa85a98024 |
| 9 | 2 | WARNING | BoardHttp.kt ~130 | BRANCH | oversize pictures re-fetched | FIXED | fa85a98024 |
| 10 | 2 | WARNING | AgentsLogic.kt ~468 | BRANCH | cookie validator | FIXED | fa85a98024 |
| 11 | 2 | CONVENTION | MainActivity.kt ~165 | BRANCH | extract AgentsHost | FIXED | fa85a98024 |
| 12 | 2 | CONVENTION | AgentsScreen ~10 | BRANCH | device pass as merge gate | DEFERRED | device checks tracked on #8046 |
| 13 | 3 | WARNING | AgentsLogic.kt ~701 | SELF | closeBoard drops visible failure | FIXED | ad2a167ec0 |
| 14 | 3 | WARNING | AgentsLogic.kt ~732 | SELF | stale page at hand-back | FIXED | ad2a167ec0 |
| 15 | 3 | WARNING | AgentsLogic.kt ~589 | BRANCH | status 0 counted as miss | FIXED | ad2a167ec0 |
| 16 | 3 | CONVENTION | android/README.md | BRANCH | Agents tab undocumented | FIXED | ad2a167ec0 |
| 17 | 4 | WARNING | AgentsHost.kt:19 | BRANCH | lifecycle import classpath | DEFERRED | compiled in a real build |
| 18 | 4 | WARNING | MainActivity.kt | BRANCH | list never returns after hand-back | FIXED | 86219e7724 |
| 19 | 4 | WARNING | AgentsPoller.kt | BRANCH | send may throw | DEFERRED | send catches Exception |
| 20 | 4 | WARNING | BoardHttp.kt | BRANCH | size-cap paths unnamed | FIXED | 86219e7724 |
| 21 | 5 | WARNING | android/README.md ~81 | SELF | contradictory Reading bullet | FIXED | 5dfe1ff960 |
| 22 | 5 | WARNING | plan ~15 | SELF | stale definition of done | FIXED | 5dfe1ff960 |
| 23 | 6 | WARNING | AgentsLogic.kt afterRead | BRANCH | missing cookie, no grace | FIXED | 6e2a1860d2 |
| 24 | 6 | WARNING | AgentsPoller.kt | BRANCH | text/html picture counted | DEFERRED | iPhone parity |
| 25 | 6 | WARNING | MainActivity.kt | BRANCH | tab script on gate page | FIXED | 6e2a1860d2 |
| 26 | 7 | BLOCKER | AgentsScreen.kt ~191 | BRANCH | duplicate session crashes list | FIXED | 3e4e127520 |
| 27 | 7 | WARNING | AgentsLogic.kt ~733 | BRANCH | ended read over a chat | FIXED | 3e4e127520 |
| 28 | 7 | WARNING | AgentsScreen.kt ~178 | BRANCH | banner key collision | FIXED | 3e4e127520 |
| 29 | 7 | CONVENTION | BoardHttp.kt ~445 | BRANCH | orphaned KDoc | FIXED | 3e4e127520 |
| 30 | 8 | WARNING | AgentsPoller.kt ~57 | BRANCH | stale cookie on pictures | FIXED | c0aaa37828 |
| 31 | 8 | WARNING | AgentsHost.kt / MainActivity.kt | BRANCH | leaving the tab by another route | DEFERRED | device check list |

Origin note: SELF is recorded only where the cited line was confirmed to come from a loop fix (rounds 3 and 5). Rounds marked "not blame-checked" are recorded as BRANCH by default, not by a lookup.

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
NITs were fixed in the round that raised them, except two declined for iPhone parity or as no-ops: the avatar letter's uppercase can expand (as on the iPhone), and fetchBytes sets no user agent or default Accept (avatarRequest sets Accept). Each round's NITs are listed in the plan's "Decisions (review round N)" sections.

### Not verified on a device
Nothing on this branch has run on a phone or an emulator. The plan's device-check list names every device-only path: the cookie read, the chat deep link, the lifecycle stop, Back, Close over the hand-back, leaving the tab by another route, TalkBack, picture decoding and the fetch size caps.

### Strengths (across all iterations)
- The rules port the iPhone's BoardLogic.swift line for line, and the header lists every Swift rule deliberately not ported (iterations 5, 7, 8).
- Cookie handling: one shared isCookieToken rule for both the cookie read and the cookie sent, Mac host checks, no redirects followed, and session names validated before use in a path (iterations 4 to 8).
- Every decision is a pure, JVM-tested step. The poller only puts steps in order, with network, clock and sleep injected, and the tests include real controls (iterations 2, 6, 7).

## Merge of #10041 (text size) (iteration 10)
Merged origin/textsize-8046 at 767c6f978b (approved delta 013a8bf215 + 767c6f978b) into agents-8046 ahead of its merge into android-shell-8046, which waits for the fleet merge hold. Conflicts in MainActivity.kt and BoardWeb.kt were resolved as a union: the agents layout (native list, poller-held load state, Close row) keeps its shape; the text-size hooks (onMainFrameStarted, onMainFrameNotOk, afterLoad after the poller's loadFinished, and BoardTextSizeScript set up before the first load) are wired into its one BoardWebViewClient; BoardWeb.kt keeps both new parameters, and onReceivedError both marks the failed main frame and reports it not-OK. The WebView keeps one chrome client, the remembered one, assigned once. ChromeClientGuardTest caught a trailing comment on that line in the first run (the guard compares the whole line), which was removed. Android unit suite after the fix: 385 tests, 0 failures, every result file fresh. Review cap: Splinter's 8-round rule (m510) applies, so converged stays false.
