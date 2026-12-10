---
pre_challenge: true
method: challenge-loop
branch: roomsfixture-8046
diff_hash: 21008741c9c1fb412ff5eb130ecfac9f920460ba36736969fe057c4e56dc8f9b
validation: passed
subdir_audit: passed
timestamp: 2026-12-10T12:39:15Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9 (5 blind reviewers a round, one per slice of the shell-to-main diff)
**Converged:** No. Splinter's 8-round cap (Liu Kang m9421). Round 9 ran only because round 8 raised a BLOCKER (Liu Kang m9440: past 8 only while a BLOCKER is open; otherwise converged: false citing the cap, never an extra round to converge). Round 9 raised no BLOCKER; its warnings were fixed after it and had no blind pass of their own.
**Total findings:** 127 ledger rows (3 BLOCKERs, 88 WARNINGs, 32 CONVENTIONs, plus 1 validation finding and 3 NITs fixed), NITs listed per round below.
**Fixed:** 86 | **Deferred:** 21 | **Duplicates:** 14 | **Rejected by measurement:** 3 | **Asked (awaiting user):** 0 (the one ASKED finding, #3 sign-out, was ruled by Liu Kang m9425 onto its own branch, signout-8046, #10662)

### Scope
The loop reviewed origin/main...android-shell-8046 (android/ and .github/workflows/android.yml) with its side branches shellfix, bridge and signout, all now merged (#10669, #10674, #10675). roomsfixture-8046 came after the cap (Liu Kang m9444): the loop never read it. This proof covers it on android-shell-8046 2c063da1fe; its diff_hash is taken against origin/main, as the gate computes it. The ledger below is the shell's loop, carried for the gate; this branch's own review is the post-cap section.

### This branch's review: after the cap (Liu Kang m9455, m9460)
- 5f067609f5 (was d7605f4a6e), the debug-only fixture: one fresh blind reviewer (sonnet), that commit alone against the plan: 1 WARNING (the fake Mac and the poller were lost on a rotation), no BLOCKER. Fixed in 5581707a9e.
- bacffead36 (was 7aa0b0daa9): the fixes to the post-cap blind read of shellfix 0e4a7ff401 (sonnet, 3 WARNINGs, no BLOCKER): Try again sets the board to load on the next rebuild; ChatMarkdown.trimmed(level) tested; an account change lets the kept readings go. App code: Liu Kang reads it at merge.
- 81579c8e39 (was e1892ea17b): RoomsPollers.get(session, make), found by the fixture's first device run (its posts went to the cancelled scope). App code, no blind read: Liu Kang reads it at merge.
- a8176d1914 and this proof: plan files only.

### Validation at this head (a8176d1914)
- Gradle: 89 suites, 1057 tests, 0 failures, 0 errors; debug and release built (-PkosmosNoPush).
- Release APK: manifest entries 0, fixture tag in dex 0, fixture address in dex 0, dexdump class lines 0. Debug control: 1, 1, 1, 156.
- validation-log: PASSED, stack typescript, hash 21008741c9c1; pre-pr ran its scoped set (65 test files and the gates), CI runs the rest; subdir audit ok.
- Device (5590, no sign-in, at e1892ea17b, the same android/ code): two posts and a third sent during a rotation each settled (1 settling, post received, 0 settling); same pid; no FATAL, no PatternSyntax.

### Per-iteration reviewer models and self-generated counts
- Iteration 1: opus. Self-generated 0.
- Iteration 2: sonnet. Self-generated 0.
- Iteration 3: opus. Self-generated 0.
- Iteration 4: sonnet. Self-generated 1 (#51), plus validation finding #61 (SELF).
- Iteration 5: opus. Self-generated 1 (#69).
- Iteration 6: sonnet. Self-generated 1 (#81).
- Iteration 7: opus. Self-generated 1 (#98). One BLOCKER (Android regex flag), fixed.
- Iteration 8: sonnet. Self-generated 1 (#105). One BLOCKER (branches compiled alone, not merged), fixed.
- Iteration 9: opus. No BLOCKER.

### Final Ledger (per iteration, as kept during the loop)


#### Iteration 1 (opus x5)
Reviewed tree: iteration 1 = android-shell-8046 dc8aaab729. Later iterations = shellfix-8046 (+ signout-8046 when built).
Each iteration = 5 blind reviewers in parallel, one per slice (slices.txt), same model; models alternate.

| # | Iter | Cat | File:Line | Origin | Description | Status | Resolution |
|---|---|---|---|---|---|---|---|
| 1 | 1 | WARNING | board/AgentsPoller.kt:88 | BRANCH | cookie() throw unguarded -> crash | FIXED | b61580d433 + AgentsPollerTest |
| 2 | 1 | WARNING | test/AgentsPollerTest.kt | BRANCH | no throwing-cookie test | FIXED | b61580d433 |
| 3 | 1 | WARNING | push/FirebasePush.kt:89, MainActivity.kt:170 | BRANCH | no sign-out path (store clear, push stop, forget) | ASKED -> ruled (a) by Liu m9425: own side branch signout-8046, card #10662; BLOCKER-level for main PR | OPEN (signout-8046) |
| 4 | 1 | WARNING | push/KosmosMessagingService.kt:20 | BRANCH | onNewToken failure never clears startedFor | FIXED | b61580d433 |
| 5 | 1 | WARNING | signin/KeystoreSessionStore.kt:45 | BRANCH | load(): no retry around boot; creates key on read | FIXED | b61580d433 (+ commit() NIT) |
| 6 | 1 | WARNING | signin/NativeSignIn.kt:429 | BRANCH | session token / TOTP secret in rememberSaveable | DEFERRED | saved state is held by the system for this app only (no persistableMode in the manifest, so not written to disk across reboots); not readable by other apps; the same token is in the Keystore store and the WebView's storage; dropping it loses the sign-in on process death mid-flow |
| 7 | 1 | WARNING | chat/ChatHost.kt:202 | BRANCH | rotation cancels a file download | FIXED | b61580d433 (ChatOpeners) |
| 8 | 1 | WARNING | chat/ChatHost.kt:95 | BRANCH | no test for account-change guard | FIXED | b61580d433 ChatPollersTest |
| 9 | 1 | WARNING | chat/ChatScreen.kt:1515 | BRANCH | TalkBack actions reach 31, no test | FIXED | b61580d433 cap + ChatReactActionsTest |
| 10 | 1 | WARNING | MainActivity.kt:453 | BRANCH | Retry with no page committed: spinner forever | FIXED | b61580d433 + source pin |
| 11 | 1 | WARNING | android/README.md:1 | BRANCH | README describes TWA as the app | FIXED | b61580d433 |
| 12 | 1 | WARNING | shell/BoardWeb.kt:66 | BRANCH | no test of the hand-off gate | FIXED | b61580d433 BoardWebHandOffTest (+ intent hardening NIT) |
| 13 | 1 | CONVENTION | shell/PressTracker.kt, ShellLoadLogic.kt, BoardStatus.kt | BRANCH | tested-but-unwired logic ships | DEFERRED (retryAction now wired) | the rest are iOS ShellLogic ports kept for the tab wiring the plan names; they are pure and add no behaviour; removing them is a scope call for the next slice |
| 14 | 1 | WARNING | board/ChatLogic.kt:1066 | BRANCH | retryResult treats 5xx as refusal | FIXED | b61580d433 |

Iteration 1: opus x5. New: 0 BLOCKER, 13 WARNING, 1 CONVENTION. Self-generated: 0.
NITs iter 1: RoomsPoller postRequest notConnected wording; double blank lines BoardHttp/AllowList; BoardLogic precedence brackets; save apply (fixed); cleanMessage surrogate split; raw invisible chars in SignIn.kt; AllowListPreview in release; ChatScreen blocked not keyed on session; duplicate import; setLastModified guard; intent selector/flags (fixed); subframe not enforced; evidence READMEs name internal agents / Mortals; ui-test-manifest in debug; LinkPreview ASCII-only URL_CHARS; isBoardPath refuses '..'; ChatMarkdown cache cost; olderPage public.

#### Iteration 2 (sonnet x5, on shellfix-8046 b61580d433)
| # | Iter | Cat | File:Line | Origin | Description | Status | Resolution |
|---|---|---|---|---|---|---|---|
| 15 | 2 | WARNING | board/LinkPreview.kt:50,119,126 | BRANCH | isBoardPath refuses ".." in the encoded picture address | FIXED | isImagePath (encoded value charset), LinkPreviewTest dot-pair case |
| 16 | 2 | WARNING | push/FirebasePush.kt:101 | BRANCH | stop never called | DUPLICATE of #3 | signout-8046 (#10662) |
| 17 | 2 | WARNING | signin/NativeSignInScreen.kt:96 | BRANCH | company sign-in cannot complete (companyReturns false) | DEFERRED | known gap, string says "cannot open yet"; App Link return is its own slice; named in the main PR body as not covered |
| 18 | 2 | WARNING | signin/NativeSignInScreen.kt:226 | BRANCH | rotation mid-request drops the answer (code spent, session issued) | FIXED | SignInFlight (process scope, taken once) + SignInFlightTest |
| 19 | 2 | WARNING | signin/NativeSignIn.kt:429 | BRANCH | credentials in rememberSaveable | DUPLICATE of #6 (deferred) | |
| 20 | 2 | WARNING | signin/KeystoreSessionStore.kt:57 | BRANCH | save ignores commit() result | FIXED | check(commit()) + logged by class name in MainActivity |
| 21 | 2 | WARNING | MainActivity.kt:~418 | BRANCH | BoardSessionScripts.apply false ignored | DEFERRED | recorded weakest part (BoardWeb.kt header): DOCUMENT_START_SCRIPT is in every WebView since 2021; without it the person meets the web sign-in, which works; fallback is the plan's later increment |
| 22 | 2 | WARNING | MainActivity.kt:~395 | BRANCH | Back exits the app instead of going back a board page | FIXED | BackHandler on canGoBack (doUpdateVisitedHistory) + source pin |
| 23 | 2 | WARNING | shell/BoardWeb.kt:68 | BRANCH | allowsSubframe unwired (iter-1 NIT, raised again) | FIXED | wired in shouldOverrideUrlLoading + BoardWebHandOffTest frame case |
| 24 | 2 | WARNING | MainActivity.kt:~418 | BRANCH | WebView never destroyed | FIXED | AndroidView onRelease destroy + source pin |
| 25 | 2 | WARNING | shell/BoardWeb.kt:98 | BRANCH | certificate error: blank page, spinner | FIXED | onReceivedSslError: cancel; main frame -> failure pane |
| 26 | 2 | WARNING | shell/SignInTheme.kt:44 | BRANCH | theme script runs on every origin | FIXED | appliesTo(coordinator origin) + SignInThemeTest |
| 27 | 2 | WARNING | shell/AppTabs.kt markScript | BRANCH | Mac-hosted board pages show their own nav under the tab bar | DEFERRED | recorded in the file; board pages on the WebView are named "not covered" in the main PR body (Liu m9419) |
| 28 | 2 | CONVENTION | shell/PressTracker.kt etc | BRANCH | unused main code | DUPLICATE of #13 | |
| 29 | 2 | CONVENTION | .github/workflows/android.yml:14,163 | BRANCH | header says TWA; must-run list misses guard suites | FIXED | header + 8 suites added |
| 30 | 2 | CONVENTION | app/src/debug/AndroidManifest.xml | BRANCH | debug APK exports fixture activities | DEFERRED | debug only, release unaffected; no debug build goes to a Play track (release step signs release only) |
| 31 | 2 | CONVENTION | test/.../chat | BRANCH | test package split | DEFERRED | NIT-grade, moving files gives no behaviour |
Iteration 2: new 1 BLOCKER-free; NEW: 12 WARNING + 2 CONVENTION (after dedup 3 duplicates). Self-generated: 0. NITs noted: REFUSED clears startedFor, percentDecode, invisible chars, keyNotKept wording, load sleep on main, BoardJson StackOverflowError, AgentsScreen stale header, rooms draft on rotation, ChatFileOpener cancelled-scope LOADING, SideEffect for foreground, LocalClipboardManager, ChatScreen size, markdown link text, ChatLogic regex test, RTL override in card names, KB rounding, tab semantics, evidence naming, handOff log, singleTop.

#### Iteration 3 (opus x5, on local merge shell + shellfix 6dc84456a9 + bridge e03f46d9c6 + signout 3baeda20ce)
| # | Iter | Cat | File:Line | Origin | Description | Status | Resolution |
|---|---|---|---|---|---|---|---|
| 32 | 3 | WARNING | MainActivity.kt:443 | BRANCH (signout) | start scripts not re-armed on a page sign-in as another account | FIXED | signout edb0cdbc4e, LaunchedEffect(session) + SessionScriptsWiringTest |
| 33 | 3 | WARNING | shell/BoardWeb.kt:104 | BRANCH | cert error before onPageStarted dropped, untested | FIXED | shellfix b7522d9c03, ShellLoad.certErrorIsThePage + test |
| 34 | 3 | CONVENTION | shell/PressTracker.kt etc | BRANCH | unused code | DUPLICATE of #13 | |
| 35 | 3 | CONVENTION | android/evidence/*-8046 | BRANCH | internal names in public evidence | FIXED | b7522d9c03 |
| 36 | 3 | WARNING | board/ChatLogic.kt:1095 | BRANCH | underscore host not a link | FIXED | b7522d9c03 + ChatMarkdownTest |
| 37 | 3 | WARNING | board/ChatMarkdown.kt:208 | BRANCH | underscore host named by full address | FIXED | b7522d9c03 |
| 38 | 3 | WARNING | signin/AppSession.kt:49 | BRANCH (signout) | page sign-in as another account keeps old push registration | REJECTED (measured) | coordinator upsert_fcm_token ON CONFLICT (token): registering for the new session moves the token; note in AppSession 70aa365462 |
| 39 | 3 | WARNING | push/FirebasePush.kt:94 | BRANCH (signout) | start after stop can register the deleted token | FIXED | signout 70aa365462, both on the one push thread |
| 40 | 3 | WARNING | signin/NativeSignInScreen.kt:224 | BRANCH | requests write cooldown/notice to the screen that asked | FIXED | b7522d9c03, carried in Outcome + pinned test with controls |
| 41 | 3 | CONVENTION | signin/SignIn.kt passkey | BRANCH | passkey code unused | DUPLICATE class of #13 (DEFERRED, same reasoning) | |
| 42 | 3 | CONVENTION | signin/* comments | BRANCH | stale comments | DEFERRED | comment-only, no behaviour; listed for the next slice |
| 43 | 3 | CONVENTION | push/FirebasePush.kt:71 | BRANCH | REFUSED clears startedFor against its KDoc | DEFERRED | retry per launch is harmless (one request); the KDoc means do not loop in-process, which holds |
| 44 | 3 | WARNING | rooms/RoomsHost.kt:35 | BRANCH | rooms poller and posts lost on rotation | FIXED | b7522d9c03 RoomsPollers + test, plan corrected |
Iteration 3: NEW 9 WARNING (1 rejected by measurement) + 3 CONVENTION. Self-generated: 0. No BLOCKER.

#### Iteration 4 (sonnet x5, on local merge shellfix b7522d9c03 + signout 70aa365462)
| # | Iter | Cat | File:Line | Origin | Description | Status | Resolution |
|---|---|---|---|---|---|---|---|
| 45 | 4 | WARNING | chat/ChatHost.kt:109 | BRANCH | ChatOpeners untested (ChatPollers half was wrong: it has ChatPollersTest) | FIXED | 4d14c5ff7a ChatOpenersTest (3 tests) |
| 46 | 4 | WARNING | chat/ChatFileOpener.kt:161 | BRANCH | open() on an ended scope leaves the card on Opening | FIXED | 4d14c5ff7a guard + test with controls |
| 47 | 4 | CONVENTION | chat/ChatFileOpener.kt:146 | BRANCH | fetchInstead debug hook in release class | DEFERRED | only ChatHost constructs it and passes nothing; a fixture hook, no input reaches it |
| 48 | 4 | WARNING | board/LinkPreview.kt:29 | BRANCH | a URL with | loses its card | FIXED | 4d14c5ff7a + LinkPreviewTest |
| 49 | 4 | WARNING | board/ChatLogic.kt:1114 | BRANCH | link regex quadratic on a long [ run | FIXED | 4d14c5ff7a {1,2000} bound + timed test |
| 50 | 4 | WARNING | board/ChatLogic.kt:972 | BRANCH | 2xx without delivery reads as failed | FIXED | 4d14c5ff7a Unconfirmed + test |
| 51 | 4 | WARNING | push/FirebasePush.kt:62 | SELF (signout 70aa365462) | untimed Tasks.await holds the push thread | FIXED | signout d341894ebf 30s bound |
| 52 | 4 | WARNING | signin/KeystoreSessionStore.kt:62 | BRANCH | unusable key never recovered on save | FIXED | 4d14c5ff7a retry then replace key |
| 53 | 4 | WARNING | signin/NativeSignIn.kt:224 | BRANCH | pending tokens and TOTP secret in saved instance state | DEFERRED | known trade-off: allowBackup=false, the bundle is app-private and system-held, it is what lets a sign-in survive process death; to be named in the main PR body's not-covered list |
| 54 | 4 | WARNING | signin/SignIn.kt:231 | BRANCH | 5xx/429/3xx with no reason reads as a wrong code | FIXED | 4d14c5ff7a notJudged + test |
| 55 | 4 | CONVENTION | signin/KeystoreSessionStore.kt etc | BRANCH | device-only classes untested on JVM | DEFERRED | Keystore and FCM do not run on the JVM; device evidence is the check |
| 56 | 4 | WARNING | MainActivity.kt sessionScripts | BRANCH | start scripts unsupported is silent | FIXED | 4d14c5ff7a log line; native pane not built (rare: WebView updates itself) |
| 57 | 4 | WARNING | AndroidManifest.xml | BRANCH | https links and notification delegation left from the TWA | DEFERRED | the native shell replaces the TWA's link handling by design (slice 1); delegation stays for a phone still on web push until native push is on; README states both |
| 58 | 4 | WARNING | build.gradle debug fixtures | BRANCH | exported fixture activities in debug APK | DEFERRED | debug only, needed for adb evidence, fake data |
| 59 | 4 | CONVENTION | MainActivity.kt:92 | BRANCH | stale KDoc names a person | FIXED | 4d14c5ff7a |
| 60 | 6.0 | BLOCKER | android/evidence/tables-8046/run.sh:8 | BRANCH | initial-validation: run.sh does not parse under bash (zsh (N) glob) | FIXED | 4d14c5ff7a find -delete; all 9 evidence scripts parse in bash and zsh |
| 61 | 4 | (validation) | ChromeClientGuardTest | SELF (iter 2 onRelease) | guard counted the null clear as a second client | FIXED | 11cad4b1cf guard ignores null, with controls |
Iteration 4: NEW 13 WARNING + 3 CONVENTION, 1 validation BLOCKER from 6.0 (validation of the shell head dc8aaab729). Self-generated: 1 (#51) + 1 validation (#61). No reviewer BLOCKER.
NITs iter 4: seenRequest empty POST body, picture bytes cap, AllowList non-atomic write, tryReceive discard, findHostActivity duplicate, openScope comment, openUri swallowed, fileWord regex alloc, stacked KDoc isImagePath, seen() 401 settled, SignInFlight handler, percentDecode surrogate, main-thread keystore sleep, REFUSED retry, release minify comment, allowContentAccess, KosmosLauncherActivity exported, isOurs breadth.

#### Iteration 5 (opus x5, on local merge shellfix 11cad4b1cf + signout d341894ebf)
| # | Iter | Cat | File:Line | Origin | Description | Status | Resolution |
|---|---|---|---|---|---|---|---|
| 62 | 5 | WARNING | board/ChatLogic.kt:104 | BRANCH | notUpdatingLine untested | FIXED | 8d51f155c3 test, 4 branches |
| 63 | 5 | WARNING | signin/NativeSignIn.kt:338 | BRANCH | afterConfirm reads proxy 5xx as wrong code | FIXED | 8d51f155c3 notJudged + test |
| 64 | 5 | WARNING | signin/NativeSignIn.kt:207,221 | BRANCH | company and terms verify same gap | FIXED | 8d51f155c3 + test with control |
| 65 | 5 | WARNING | signin/KeystoreSessionStore.kt:54 | BRANCH | sleep/commit on UI thread | DEFERRED | the sleep runs only when a Keystore call fails (around boot), once, 300ms; commit() is a one-key write; moving the store off main reorders the sign-in state machine for a rare stall (NIT in iteration 4 too) |
| 66 | 5 | WARNING | signin/SignInHttp.kt:99 | BRANCH | status mapping untested | DUPLICATE of #55 (DEFERRED) | |
| 67 | 5 | CONVENTION | signin/NativeSignInScreen.kt:117 | BRANCH | unused onWeb/companyReturn/AllowListPreview | DUPLICATE class of #13 (DEFERRED) | |
| 68 | 5 | WARNING | MainActivity.kt:488 | BRANCH | error pane transparent over WebView | FIXED | 8d51f155c3 opaque background |
| 69 | 5 | WARNING | shell/BoardWeb.kt:111 | SELF (iter 2 b... onReceivedSslError) | cert error reads as Mac asleep | FIXED | 8d51f155c3 certificateFailure + test |
| 70 | 5 | WARNING | MainActivity.kt:238 | BRANCH | selected tab lost on rotation | FIXED | 8d51f155c3 rememberSaveable |
| 71 | 5 | WARNING | BoardTabBar.kt:46 | BRANCH | tabs lack Role.Tab/selected, under 48dp | FIXED | 8d51f155c3 selectable + heightIn |
| 72 | 5 | CONVENTION | shell/PressTracker.kt, BoardStatus.kt | BRANCH | unwired ports | DUPLICATE of #13 (DEFERRED) | |
| 73 | 5 | CONVENTION | shell/BoardScripts.kt:7 | BRANCH | KDoc says markScript always runs | FIXED | 8d51f155c3 claim corrected to what BoardSessionScripts does |
| 74 | 5 | WARNING | board/RoomsLogic.kt:516 | BRANCH | deleted/hidden room posts stay shown until reopen | DEFERRED | iPhone mergeRoom does the same (parity port); a fix belongs to both apps: #10664 |
Iteration 5: NEW 10 WARNING + 1 CONVENTION (3 CONVENTION + 1 WARNING duplicates). Self-generated: 1 (#69). No BLOCKER.
NITs iter 5: macHeaders https guard placement, hostOf port range, URL trailing ] vs ', long KDoc line, UI-saved tokens (again), raw invisible chars in SignIn.kt, notification id hash collision, framework ExifInterface, cookie read x3, forgetAll .gone churn, Log.w full exception, duplicate import ChatScreen, pollers held for process, ChatScreen size, picture() unguarded, Page.partial dead, macHeaders json param, int() BigInteger, postRequest null reason, Opens the chat wording, PushTapProof commit on main, SweepDots label, kotlinOptions deprecated, android.yml comment drift.

#### Iteration 6 (sonnet x5, on local merge shellfix 8d51f155c3 + signout d341894ebf)
| # | Iter | Cat | File:Line | Origin | Description | Status | Resolution |
|---|---|---|---|---|---|---|---|
| 75 | 6 | CONVENTION | board/LinkPreview.kt:115 | BRANCH | imageRequest KDoc stacked on isImagePath | FIXED | 3ee066d910 |
| 76 | 6 | CONVENTION | iteration-N comment tags | BRANCH | review history in comments | DEFERRED | traceability to the ledger and card; not behaviour |
| 77 | 6 | CONVENTION | board/BoardHttp.kt:68 | BRANCH | UrlBoardNet.send untested | FIXED | 3ee066d910 UrlBoardNetTest (4, with a control) |
| 78 | 6 | CONVENTION | chat/ChatFileCards.kt:74 | BRANCH | cardBadge untested | FIXED | 3ee066d910 ChatFileCardBadgeTest |
| 79 | 6 | CONVENTION | chat/ChatHost.kt:65 | BRANCH | isRecreation untested | REJECTED (measured) | ChatEarlierTest:342-344 tests it |
| 80 | 6 | CONVENTION | chat composables | BRANCH | no Compose tests for EmojiPanel, ChatSearchBar etc | DUPLICATE class of #55 (DEFERRED) | logic unit-tested; UI checked on device |
| 81 | 6 | WARNING | signin/SignInFlight.kt:31 | SELF (iter 2) | a throwing request crashes the app | FIXED | 3ee066d910 catch + test |
| 82 | 6 | WARNING | signin/NativeSignInScreen.kt:327 | BRANCH | review/setup requests write the old screen's state; resend reads old screen | FIXED | 3ee066d910 Outcome flags; guard widened with controls |
| 83 | 6 | WARNING | push/FirebasePush.kt:80 | BRANCH | REFUSED re-sent every recreation | FIXED (was DEFERRED #43, whose reasoning wrongly assumed once per launch) | signout d8cf3ec678 sendAgainThisProcess + test |
| 84 | 6 | WARNING | android.yml must-run list | BRANCH | 7 guard suites missing | FIXED (5 on shellfix) | 3ee066d910; PageBridgeTest + SessionScriptsWiringTest join after their side PRs merge (adding them now conflicts across side branches) |
| 85 | 6 | WARNING | build.gradle / android.yml | BRANCH | release variant never built in CI | FIXED | 3ee066d910 unsigned assembleRelease step; local Gradle script builds it too |
| 86 | 6 | WARNING | AndroidManifest.xml:45 | BRANCH | KosmosLauncherActivity exported without filter | FIXED | 3ee066d910 exported=false (only LoadErrorActivity starts it, in-process) |
| 87 | 6 | WARNING | MainActivity.kt:170 | BRANCH | Keystore load on main thread | DUPLICATE of #65 (DEFERRED) | |
| 88 | 6 | CONVENTION | android/README.md | BRANCH | TWA-era sections; Play policy not re-checked | DEFERRED | README marks the TWA part "Before #8046"; the Play policy re-check goes in the main PR's not-covered list |
| 89 | 6 | CONVENTION | AndroidManifest.xml:25 | BRANCH | comment overclaims device verification | FIXED | 3ee066d910 |
Iteration 6: NEW 7 WARNING + 6 CONVENTION (1 rejected by measurement, 3 duplicate/deferred). Self-generated: 1 (#81). No BLOCKER.

#### Iteration 7 (opus x5, on local merge shellfix 3ee066d910 + signout d8cf3ec678)
| # | Iter | Cat | File:Line | Origin | Description | Status | Resolution |
|---|---|---|---|---|---|---|---|
| 90 | 7 | BLOCKER | board/RoomsLogic.kt:806 | BRANCH | Rooms.flat Regex("(?U)\\s+") is a syntax error on Android ICU; reached when the person's own post settles | FIXED | 38143d4f39 Chat.sameWords |
| 91 | 7 | WARNING | test (none) | BRANCH | no guard against (?U)/UNICODE_CHARACTER_CLASS in src/main | FIXED | 38143d4f39 RegexFlagGuardTest with controls |
| 92 | 7 | WARNING | board/ChatPoller.kt:536 | BRANCH | reply brought by a press/Try again read never marked seen | FIXED | 38143d4f39 seenOwed + behaviour test (control not run with fix reverted: reasoned) |
| 93 | 7 | WARNING | signin/SignInHttp.kt:17 | BRANCH | untested; header says device-only though Robolectric has org.json | FIXED | 38143d4f39 SignInHttpTest (local server) |
| 94 | 7 | WARNING | push/FirebasePush.kt:63-122 | BRANCH | stop/start order untested | FIXED | signout 0e9c1def39 PushLifecycle + PushLifecycleTest |
| 95 | 7 | WARNING | signin/KeystoreSessionStore.kt:54 | BRANCH | sleep+retry on main thread | DUPLICATE of #65 (DEFERRED) | |
| 96 | 7 | WARNING | signin/NativeSignInScreen.kt:523 | BRANCH | Allow poll applies unchanged outcome every 3 s, clearing line/busy | FIXED | 38143d4f39 pollChangesNothing + test |
| 97 | 7 | CONVENTION | signin/SignIn.kt:624 | BRANCH | comment says org.json not on test classpath | FIXED | 38143d4f39 |
| 98 | 7 | CONVENTION | PushLogicTest.kt:284 | SELF (d8cf3ec678, iter 6 fix) | source-text pin, not behaviour | FIXED (deleted) | signout 0e9c1def39 |
| 99 | 7 | WARNING | MainActivity.kt:426 / shell/BoardWeb.kt | BRANCH | no onRenderProcessGone: a dead renderer ends the app | FIXED | 38143d4f39 handled + WebView rebuilt (key(webGeneration)); BoardRendererTest |
| 100 | 7 | WARNING | android.yml:205, build.gradle:25 | BRANCH | no KOSMOS_FIREBASE_CONFIG in CI/README: silent no-push release | FIXED | 38143d4f39 CI ::warning:: + README Native push |
| 101 | 7 | WARNING | android/README.md CI + Push | BRANCH | sections describe the earlier app | FIXED | 38143d4f39 |
| 102 | 7 | WARNING | evidence/*-8046/run.sh | BRANCH | scripts could drive/kill another agent's 5590 emulator | FIXED | 38143d4f39 refuse when in use; control: 5554 (another agent's) read in use, 5590 free |
| 103 | 7 | CONVENTION | shell/PressTracker.kt, BoardStatus.kt, AppTabs.kt, ShellLoadLogic.kt | BRANCH | ported logic no production code calls (minify off, so it ships) | DEFERRED | iPhone-parity logic staged for the tab-lifecycle increments, unit-tested; named in the main PR's not-covered list |
| 104 | 7 | CONVENTION | shell/AppTabs.kt:73 | BRANCH | signInHost copies strings.xml hostName | FIXED | 38143d4f39 AppTabsTest pins it |
NITs iter 7: AgentsPoller picture unguarded; Rooms.merge keeps removed rows; ChatLogic cookie scheme check; linkHost IPv6; hostOf IPv6 port; ChatSearch matches hidden text; sameDay Calendar churn; bare address loses ")"; ChatScreen keys (blocked, linksSheet); ChatOpeners leak on recreation; capsule scroll; clipboard sensitive flag; findActivity dup (CONVENTION-level, deferred as nit); FQ names; bytes!!; onWeb unused; saved-state TOTP (dup #53); wall clock window; base64url lenient; must-run list (fixed); SweepDots font scale; script navigation opens browser (iOS parity); debug fixtures share real stores (dup #58).
Iteration 7: NEW 1 BLOCKER (fixed), 10 WARNING, 4 CONVENTION. Self-generated: 1 (#98). The BLOCKER is closed.

## Liu m9440 (rulings)
- Device check adds: on a shellfix build, post in a room as the test account, wait for it to settle, app alive; same once in a chat. Keep scrubbed logcat around each settle.
- Past round 8 only while a NEW BLOCKER from round 8 is open; else converged: false citing Splinter's cap. No extra round to converge.
- Order: Gradle green, device check, then side PRs shellfix, bridge, signout to Liu one at a time.

#### Iteration 8 (sonnet x5, on local merge shellfix 38143d4f39 + signout 0e9c1def39)
| # | Iter | Cat | File:Line | Origin | Description | Status | Resolution |
|---|---|---|---|---|---|---|---|
| 105 | 8 | BLOCKER | push/FirebasePush.kt:96 | SELF (shellfix b61580d433 iter 1 x signout 0e9c1def39 iter 7) | tokenChanged references startedFor that iter 7 moved into PushLifecycle: the combined tree does not compile (each branch alone did) | FIXED | signout fb10a06e46 (now 4bad528ffa) PushLifecycle.retryNext + test; branches restacked shellfix <- bridge <- signout so each Gradle run builds what merges |
| 106 | 8 | WARNING | push/KosmosMessagingService.kt:36 | BRANCH | signed-in gate untested | FIXED | 344d94b535 KosmosMessagingServiceTest with control |
| 107 | 8 | WARNING | signin/NativeSignInScreen.kt:133 | BRANCH | tokens/TOTP secret in saved-instance Bundle | DUPLICATE of #53 (DEFERRED) | |
| 108 | 8 | WARNING | signin/SignInHttp.kt:131 | BRANCH | unbounded body read | FIXED | 344d94b535 64 KB cap + test |
| 109 | 8 | WARNING | push/PushRegistrar.kt:41 | BRANCH | session bearer to a non-https origin unchecked | FIXED | 344d94b535 + test with control |
| 110 | 8 | WARNING | signin/KeystoreSessionStore.kt:80 | BRANCH | clear ignores commit result | FIXED | 344d94b535 retry once, log |
| 111 | 8 | CONVENTION | Keystore*/SessionStore/SignIn/DeviceKeyCrypto docs | BRANCH | stale "not tested / following increment / EncryptedSharedPreferences" | FIXED (deleted) | 344d94b535 |
| 112 | 8 | CONVENTION | signin/DeviceKeyCrypto.kt:80 | BRANCH | malformed DER throws index error | FIXED | 344d94b535 + test |
| 113 | 8 | WARNING | board/ChatLogic.kt:1098 | SELF-adjacent (iter 3 underscore fix) | isWebLink via java.net.URI drops | [] links the board links | FIXED | 344d94b535 hostOf-based + tests both ways |
| 114 | 8 | WARNING | (outside this diff) | n/a | a finding about files already on main | REJECTED (measured) | not in this branch's diff; raised to Liu separately |
| 115 | 8 | NIT->fixed | shell/ShellLinkLogic.kt:84 | BRANCH | handOffPackage first vs parseUri last package= | FIXED | 344d94b535 exactly one package field |
| 116 | 8 | NIT->fixed | android.yml must-run | BRANCH | PageBridgeTest/BoardScriptsTest/SessionScriptsWiringTest missing | FIXED | bridge 5167d17b25, signout edb705dea7 (+PushLifecycleTest, AppSessionTest) |
| 117 | 8 | NIT->fixed | build.gradle minify comment | BRANCH | says a TWA has no code | FIXED | 344d94b535 |
NITs iter 8 kept: ChatOpeners in composition; dead-scope silent no-op; @MainThread; LocalClipboardManager deprecation; ChatScreen size; UrlBoardNet more cases; AllowList plain writes; skip lag; isoDate Feb 30; RoomsPoller state placement (CONVENTION, deferred as style); tap-agent evidence host (on main); NEW_WINDOW unused; ChatFiles bidi display name; sizeText rounding; parseRows doc; fileWord regex hoist; seen() 4xx; AppSession thread; notificationId hash.
Iteration 8: NEW 1 BLOCKER (fixed), 6 WARNING, 2 CONVENTION. Self-generated: 1 (#105). Per Liu m9440, a BLOCKER raised in round 8 -> round 9 reviews its fix.

#### Iteration 9 (opus x5, on signout edb705dea7 = shellfix 344d94b535 + bridge 5167d17b25 + signout; run because round 8 raised a BLOCKER, Liu m9440)
| # | Iter | Cat | File:Line | Origin | Description | Status | Resolution |
|---|---|---|---|---|---|---|---|
| 118 | 9 | WARNING | rooms/RoomsHost.kt:224-233 | BRANCH | read loops not keyed on poller: a session change leaves them on the old poller | FIXED (after last review) | shellfix 0e4a7ff401 |
| 119 | 9 | WARNING | signin/KeystoreSessionStore.kt:36 | BRANCH | Keystore + sleep on main thread | DUPLICATE of #65 (DEFERRED, third raise; named in PR not-covered) | |
| 120 | 9 | WARNING | signin/SignInFlight.kt:31 | SELF (iter 2 flight) | landed answer has no age: a later screen applies a stale one | FIXED (after last review) | shellfix 0e4a7ff401 MAX_AGE_MS 60 s + clock test |
| 121 | 9 | WARNING | push/PushLifecycle.kt:53 | SELF (iter 7) | stop() getToken mints a token | FIXED (after last review) | signout 37d7490fb6 sentToken + refreshed; tests |
| 122 | 9 | WARNING | board/ChatMarkdown.kt:78 | BRANCH | process-wide caches never cleared (memory, previous account's text) | FIXED (after last review) | shellfix 0e4a7ff401 forget() on trim + account change; test |
| 123 | 9 | WARNING | MainActivity.kt:429 | BRANCH | board WebView has no DownloadListener: board-page downloads do nothing | DEFERRED -> card #10666 | WebView board pages are in the PR not-covered list |
| 124 | 9 | WARNING | app/build.gradle:25 | BRANCH | local release without Firebase builds silently | FIXED (after last review) | shellfix 0e4a7ff401 release guard, -PkosmosNoPush in CI; control in local Gradle script |
| 125 | 9 | WARNING | MainActivity.kt:447 | SELF (iter 7) | renderer rebuild unbounded, no loadStarted | FIXED (after last review) | shellfix 0e4a7ff401 second death within a minute waits for Try again; test |
| 126 | 9 | CONVENTION | shell/PressTracker.kt etc | BRANCH | ported code unreachable | DUPLICATE of #103 (DEFERRED) | |
| 127 | 9 | CONVENTION | MainActivity.kt:453 | BRANCH | BoardSessionScripts/PageBridge results ignored | DEFERRED | the unsupported-WebView case is logged (iter 4); a visible fallback needs a product decision on what to show; named in PR |
NITs iter 9: foreground lambda in composition; cookie read x3; findActivity dup; stillCurrent getOrPut; postRequest null message; BoardHttp JSONObject outside try; partial arm unreachable; row key prefix; AllowList unbounded wait; saved-state tokens (#53); keyNotKept screen-lock advice; passkey dead code; literal invisible chars; channel name locale; Keystore classes untested; signInHost (fixed earlier); WebView allowContentAccess; SweepDots label; exported debug fixtures (#58); must-run pure suites; cookie https in macHeaders; ChatFiles bidi name; olderCount reader.
Iteration 9: NEW 0 BLOCKER, 7 WARNING (2 dup/deferred), 2 CONVENTION. No new BLOCKER.

## LOOP END
Rounds: 9 (cap 8 per Splinter; round 9 only because round 8 raised a BLOCKER, closed in round 8's fixes and reviewed in round 9). No BLOCKER open.
converged: false (Splinter's 8-round cap, Liu m9421/m9440). Round 9's warnings were fixed after the last review round and had no blind pass of their own.
Final heads: shellfix 0e4a7ff401, bridge 1c2ca36fe3, signout 37d7490fb6.


## Final validation (shellfix-8046 at 5a032d3f1a)
- Gradle through queued-heavy: `:app:testDebugUnitTest :app:assembleDebug :app:assembleRelease -PkosmosNoPush`, rc 0, 85 suites, 1030 tests, 0 failures, 0 errors. Release-guard control: a release with no Firebase settings and no -PkosmosNoPush refuses.
- validation-log through queued-heavy: PASSED, stack typescript, hash 702afe5b616c (pre-pr: 496 pass, 0 fail). The subdir CLAUDE.md audit passed. Worktree clean.
- Device, 5590 emulator, function level only: Chat.sameWords (which Rooms.flat now calls) ran in the debug chat fixture on the device's regex engine with the app on the same pid and no FATAL or PatternSyntax line. A real room settle on the device is roomsfixture-8046 (Liu Kang m9444).
