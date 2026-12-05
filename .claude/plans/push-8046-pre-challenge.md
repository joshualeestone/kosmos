---
pre_challenge: true
method: challenge-loop
branch: push-8046
diff_hash: 4d8544c0d4b85b8bd2616634c676eaa9b8869b7c3e354da984c6ffb82e71033a
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T06:23:43Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the round cap after iteration 8 with no BLOCKER open: Splinter's standing usage rule
(2026-10-22, restated in Fleet Builders m510 on 2026-10-26) ends a review loop at 8 rounds unless a BLOCKER is
still open. Iteration 8 raised no BLOCKER; its findings were fixed or deferred below.
**Fixed:** most findings in every iteration | **Deferred:** listed per iteration | **Asked (awaiting user):** 0

Final validation (6j): validation_log_run_or_skip through queued-heavy on 0065eb4997, VALIDATION_RC=0,
AUDIT_RC=0 (pre-pr: 485 tests, 484 pass, 1 skipped). That helper does not run the Android build, so separately:
`gradlew testDebugUnitTest assembleDebug` on 0065eb4997, 166 of 166 Robolectric tests passing (fresh results).
Mutations proven red, then restored green: dropping the tap-proof check, dropping the signed-out notice check.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] push/PushLogic.kt — a second copy of the Mac host rule --> FIXED (6fdeb6f730): delegates to ShellLoad.isMacHost
- [WARNING] push/PushPermission.kt — the notification ask at sign-in contradicts the iOS ruling kosmos#7222 --> FIXED (6fdeb6f730): removed; PushLogic.offersAsk for the Agents screen
- [WARNING] MainActivity.kt — a second tap on the same page did not load --> FIXED (6fdeb6f730): PushTap(url, seq)
- [WARNING] KosmosMessagingService.kt — a cold FCM process had no FirebaseApp --> FIXED (6fdeb6f730): ensureApp in onCreate
- [WARNING] build.gradle — config values written unescaped into BuildConfig --> FIXED (6fdeb6f730): javaString
- [NIT] MainActivity.kt — setIntent missing in onNewIntent --> FIXED (6fdeb6f730)

#### Iteration 2
**Reviewer model:** sonnet
**Self-generated:** 1 (a rotation comment written in iteration 1, deleted)
- [WARNING] MainActivity.kt — a tap over a failed load kept the failure screen --> FIXED (bf33e7d4fe)
- [WARNING] push/PushNotices.kt — PendingIntent immutability untested --> FIXED (bf33e7d4fe)
- [WARNING] push/PushRegistrar.kt — the register POST followed redirects with the session --> FIXED (bf33e7d4fe)
- [WARNING] MainActivity.kt — a tapped Mac page opens signed out --> DEFERRED, then addressed in iteration 3 and corrected in iteration 7
- [WARNING] build.gradle — a bad config path fails the build --> DEFERRED: loud failure is intended

#### Iteration 3
**Reviewer model:** opus
**Self-generated:** 0
- [BLOCKER] MainActivity.kt / PushNotices.kt — MainActivity is exported and every Mac is a valid host, so any app could open a page of its choosing full screen --> FIXED (cb0abbe7e6): PushTapProof; mutation proven red
- [WARNING] PushNotices.kt — a start replayed from Recents reopened a tap --> FIXED (cb0abbe7e6)
- [WARNING] FirebasePush.kt — stop left auto-init on --> FIXED (cb0abbe7e6)
- [WARNING] KosmosMessagingService.kt — handle untested --> FIXED (cb0abbe7e6)
- [WARNING] MainActivity.kt — session hand-off to the Mac page --> FIXED (cb0abbe7e6) by #kst=; SUPERSEDED in iteration 7 (that put the account session in a URL)
- [NIT] comments, notification-id separator --> FIXED (cb0abbe7e6)

#### Iteration 4
**Reviewer model:** sonnet
**Self-generated:** 1 (the restored tap, written in iteration 3)
- [WARNING] MainActivity.kt — the tapped page was lost on recreation --> FIXED (bcbda9cf8e): saved state
- [WARNING] MainActivity.kt — a tap from while signed out opened after sign-in --> FIXED (bcbda9cf8e): PushTap.forBoard, tested
- [WARNING] FirebasePush.kt — registers with notifications off --> DEFERRED: deliberate, plan says why
- [WARNING] MainActivity.kt — same-document fragment load --> obsolete after iteration 7 (no fragment)
- [NIT] PushTapProof.kt — disk write per launch --> FIXED (bcbda9cf8e): cached in memory
- [NIT] PushNoticesTest.kt — tautological configured() check --> FIXED (bcbda9cf8e): removed

#### Iteration 5
**Reviewer model:** opus
**Self-generated:** 1 (the signed-out watermark from iteration 4)
- [WARNING] MainActivity.kt — the signed-out watermark was lost on recreation --> FIXED (e93d3d5226): rememberSaveable
- [WARNING] KosmosMessagingService.kt — FirebaseApp only made in this service --> FIXED (e93d3d5226): resValues for Firebase's start-up provider, checked with a fake config
- [WARNING] MainActivity.kt — no ActivityScenario test --> DEFERRED: the rules are pure helpers, each tested
- [CONVENTION] PushLogic.kt — #kst= session unchecked --> FIXED (e93d3d5226), then obsolete after iteration 7
- [NIT] emoji clipping, missing failure logs, inert analytics meta-data --> FIXED (e93d3d5226)

#### Iteration 6
**Reviewer model:** sonnet
**Self-generated:** 1 (the restored tap)
- [WARNING] MainActivity.kt — rotation re-registers --> FIXED (d3de6eaf39): once per process per session
- [WARNING] MainActivity.kt — rotation reopens the tapped page --> DEFERRED: the base shell reopens the launcher; keeping the current page is base-shell WebView state
- [WARNING] FirebasePush.kt — stop skipped deleteToken on a fetch failure --> FIXED (d3de6eaf39)
- [WARNING] plan — Android 13+ shows nothing until the ask --> FIXED (d3de6eaf39): stated in the plan
- [NIT] service test never ran onCreate --> FIXED (d3de6eaf39)

#### Iteration 7
**Reviewer model:** opus
**Self-generated:** 2 (the #kst= hand-off from iteration 3; startedFor from iteration 6)
- [WARNING] PushLogic.kt / MainActivity.kt — the long-lived account session went in #kst= to any Mac a push named --> FIXED (b49bb39ec3): the tap loads the coordinator front door ?open=&agent= (sw.js frontDoorUrl), which checks the account and mints its own short-lived token
- [WARNING] FirebasePush.kt — a notice for another account opens with this session --> FIXED (b49bb39ec3) by the same change
- [WARNING] FirebasePush.kt — a failed registration never retried in-process --> FIXED (b49bb39ec3)
- [CONVENTION] KosmosMessagingService.kt / FirebasePush.kt comments, duplicate channel id --> FIXED (b49bb39ec3)
- [NIT] PushTapProof.kt — first proof written with apply --> FIXED (b49bb39ec3): commit

#### Iteration 8
**Reviewer model:** sonnet
**Self-generated:** 1 (startedFor)
- [WARNING] PushLogic.kt frontDoorUrl — whether the sign-in page opens the Mac without a press in the board WebView --> DEFERRED: the device test's question, recorded in the plan and on the card
- [WARNING] KosmosMessagingService.kt — a notice drawn with no session --> FIXED (0065eb4997): mutation proven red
- [WARNING] FirebasePush.kt — startedFor races --> FIXED (0065eb4997): AtomicReference, compareAndSet
- [WARNING] build.gradle — a set-but-wrong config fails every task --> DEFERRED: intended (iteration 2)
- [WARNING] MainActivity.kt — process-death restore reopens the tapped page --> DEFERRED: same call as iteration 6
- [NIT] android/.gitignore — google-services.json --> FIXED (0065eb4997)
- [NIT] notification-id collision, initializeApp race --> DEFERRED: negligible; the lookup is by name and start is wrapped

Stopped here: round cap reached with no BLOCKER open.

### Final Ledger (deferred items)

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 2 | WARNING | android/app/build.gradle | BRANCH | Bad config path fails the build | DEFERRED | intended |
| 2 | 4 | WARNING | push/FirebasePush.kt | BRANCH | Registers with notifications off | DEFERRED | deliberate, in plan |
| 3 | 5 | WARNING | MainActivity.kt | BRANCH | No ActivityScenario test | DEFERRED | helpers tested |
| 4 | 6 | WARNING | MainActivity.kt | SELF | Rotation reopens the tapped page | DEFERRED | base-shell WebView state |
| 5 | 8 | WARNING | push/PushLogic.kt | SELF | Front door may need a press in-app | DEFERRED | device test |

### Strengths (across all iterations)
- The exported launcher is closed to other apps: a per-install proof, Recents replay refused, immutable PendingIntent (iterations 4 to 8)
- No credential in any URL; a tap goes through the coordinator's own account check (iteration 8)
- Host and session rules reuse ShellLoad.isMacHost and sw.js TAP_SESSION rather than copies (iterations 4 to 8)
- A build without Firebase settings builds, tests and has push fully off (iterations 4 to 8)
