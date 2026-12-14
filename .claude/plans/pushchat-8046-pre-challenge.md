---
pre_challenge: true
method: challenge-loop
branch: pushchat-8046
diff_hash: eda02c93da7c52d263b8798c49cdd0c9cf1a444462a029efd9a7236ecb0c29af
validation: passed
subdir_audit: passed
timestamp: 2026-12-07T16:30:29Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3, on android-shell-8046 at f29c9d6564.
**Converged:** Yes. Iteration 3 raised no BLOCKER, WARNING or CONVENTION, only NITs.
**Total findings:** 4 actionable (0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs), 9 NITs.
**Fixed:** 4 | **Deferred:** 0 | **Asked (awaiting user):** 0
**Diff reviewed:** `git diff origin/android-shell-8046...HEAD`. The hash above is the hook's `origin/main...HEAD` form.
**Final validation:** 13e6d3785d (the last code change), Gradle testDebugUnitTest + assembleDebug through
tools/queued-heavy.sh: 746 tests, 0 failures, 0 errors, 0 skipped. After it: the plan's Verified section and this proof
only. The validation helper is not used in this repo's Android lane: the full suite goes through the shared heavy queue.
**Reviewer models:** opus (iterations 1, 3), sonnet (iteration 2).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatOnScreenTest.kt: the "keeps its own" test cannot fail on an unconditional clear (Compose disposes the old effect first) --> FIXED (e02a8350b0: renamed to the switch it shows; aClosingChatLeavesAnotherChatsValue sets another value by hand and fails on an unconditional clear)
- [WARNING] ChatOnScreenTest.kt: the background case set a flag by hand, never the lifecycle that feeds it; on Android a data push arrives in the background --> FIXED (e02a8350b0: ChatOnScreen reads the lifecycle itself; the test stops and starts a real activity)
- [NIT] long qualified names in ChatHost --> FIXED (imports)
- [NIT] the https-only origin should say it is deliberate --> FIXED (KDoc)
- [NIT] handle's new parameter before signedIn (types differ; compiler catches a mix-up)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] "on screen" is coarse: STARTED holds with the notification shade or a dialog over the chat --> FIXED (13e6d3785d: README states it, as on the iPhone)
- [WARNING] the locked-screen case rests on ON_STOP, untested --> FIXED (13e6d3785d: README and plan mark it reasoned; PR says so)
- [NIT] import order --> FIXED (13e6d3785d)
- [NIT] global value and other tests (none compose ChatHost); [NIT] the observer's start value (correct)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [NIT] a second lifecycle tracker beside ChatHost's; [NIT] the switch test's name; [NIT] an @Before reset; [NIT] onScreen and afterClose could be internal
**Converged** -- no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ChatOnScreenTest.kt:46 | BRANCH | own-only clear untested | FIXED | e02a8350b0 |
| 2 | 1 | WARNING | ChatOnScreenTest.kt:38 | BRANCH | background not driven by the lifecycle | FIXED | e02a8350b0 |
| 3 | 2 | WARNING | ChatHost.kt:133 | BRANCH | coarse on-screen rule undocumented | FIXED | 13e6d3785d (README) |
| 4 | 2 | WARNING | ChatHost.kt:131 | BRANCH | lock case reasoned, not measured | FIXED | 13e6d3785d (README, plan, PR) |

### NITs (non-blocking, across all iterations)
- [NIT] handle's parameter order (iteration 1)
- [NIT] a second lifecycle tracker beside ChatHost's foreground, kept so the test drives a real activity (iteration 3)
- [NIT] onScreen and afterClose public on a public object (iteration 3)

### Strengths (across all iterations)
- the rule matches PushBridge.showsBanner and the fields fcm.rs sends (all)
- keyed on Mac and session, cleared on stop, @Volatile across FCM's thread (all)
- the service test gives the suppressed notice its own id, so a drawn one would be a second notification (iterations 1, 3)
