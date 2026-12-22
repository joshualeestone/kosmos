---
pre_challenge: true
method: challenge-loop
branch: signincancel-11731
diff_hash: 1a89efd92784e5630cf46801cc21d9487d8a89ff6f145df65901307f7dd615c8
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T20:33:14Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes
**Total findings:** 26 (0 BLOCKERs, 10 WARNINGs, 0 CONVENTIONs, 16 NITs)
**Fixed:** 9 | **Deferred:** 1 | **Asked (awaiting user):** 0

Validation (validation_log_run_or_skip plus the subdir audit) passed before iteration 1 and after every iteration's
commit: 533 tests, 0 failures each time. The Android code cannot build on this computer (no Java), so CI's android
workflow ran on throwaway probe branches: the fix green (51155849763; again on the iteration 2 head, 51159226006), and
the same test with the watcher's disconnect removed red (51155857911: aCancelledCallDisconnectsAtOnce FAILED).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] SignInHttp.kt:131 and class doc: claimed a cancel stops a blocked connect; disconnect() has no socket then --> FIXED (d1acd67334): claim narrowed, plan states the connect is not covered
- [WARNING] SignInHttpTest.kt:117: Robolectric runs the JVM's HttpURLConnection, not Android's; only the read phase is tested --> FIXED (d1acd67334): the plan says what the test covers and what it does not; the probe runs are cited
- [NIT] SignInHttpTest.kt:126: only the timing bound tells the fix from the mutation; the comment read as if every assertion did (comment corrected in d1acd67334)
- [NIT] SignInHttp.kt:98: the ensureActive() arm in guarded has no test showing it is needed
- [NIT] NativeSignInScreen.kt: the callers' withContext(Dispatchers.IO) wrappers

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] SignInHttp.kt:139: a cancel during connect() still sent the request once the connect finished --> FIXED (41f9e0de12): ensureActive() after connect(), before anything is written
- [NIT] SignInHttp.kt:41: key and signing work runs on the caller's dispatcher
- [NIT] NativeSignInScreen.kt:226: redundant IO wrappers
- [NIT] SignInHttpTest.kt:129: the 1 s bound is tight

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 0
- [WARNING] SignInHttp.kt:132-156: on every finished call the watcher and the request thread both called disconnect() at once; the JVM's HttpURLConnection can throw, and a throw in the watcher turned a real answer into no answer --> FIXED (722540d02d): only the watcher disconnects, inside runCatching
- [NIT] plan and KDoc: the screen's IO wrappers are not redundant for the key work (fixed in 722540d02d: the docs say keep them)
- [NIT] SignInHttpTest.kt:126: the 1 s bound
- [NIT] SignInHttpTest.kt:127: isCancelled adds little

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] SignInHttpTest.kt:130: the 1 s bound could flake on a loaded CI runner --> FIXED (b2eede5cc8): 5 s; the unfixed call takes the 15 s timeout
- [WARNING] SignInHttp.kt:128-134: on a saturated IO pool the watcher's disconnect waits for a thread --> FIXED (b2eede5cc8): stated in the plan
- [NIT] SignInHttp.kt:25: class comment about callers' IO context
- [NIT] plan: confirm the mutation probe ran (it did, 51155857911)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above (both prose claims written in iterations 2 and 1; fixed by deleting the claim, per 6e)
- [WARNING] SignInHttp.kt:146-151 and plan: claimed a cancel between the post-connect check and the write is caught by the disconnect; on the JVM's HttpURLConnection the next stream call connects again and sends --> FIXED (cacc5f543d): claim deleted; the plan states the window as not closed
- [WARNING] SignInHttp.kt:23-25: claimed a call whose screen is gone ends; the POSTs run in SignInFlight's app scope and are never cancelled --> FIXED (cacc5f543d): claim deleted; the plan names the two screen-tied calls cancelled today and rewrites the weakest premise
- [NIT] SignInHttp.kt:157-159: the success path now hops to another IO thread for the disconnect
- [NIT] SignInHttpTest.kt:120: answered is a plain captured var (read after the join, which orders it)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] SignInHttpTest.kt:118: the test is the only evidence disconnect() unblocks a read; a green CI run should be required --> DEFERRED: already met, fix green on CI (51155849763) and the disconnect-removed mutation red (51155857911)
- [WARNING] SignInHttpTest.kt:120: if the server never holds the request, the launched call is left running --> FIXED (e392b68873): the test cancels it
- [NIT] SignInHttp.kt:23: KDoc wrapping (reflowed in e392b68873)
- [NIT] SignInHttp.kt:94: guarded is suspend inline; compiles

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | SignInHttp.kt:131 | BRANCH | Claimed a cancel stops a connect | FIXED | d1acd67334 |
| 2 | 1 | WARNING | SignInHttpTest.kt:117 | BRANCH | Test covers the JVM connection and the read only | FIXED | d1acd67334 |
| 3 | 2 | WARNING | SignInHttp.kt:139 | BRANCH | Cancel during connect still sent the request | FIXED | 41f9e0de12 |
| 4 | 3 | WARNING | SignInHttp.kt:132-156 | BRANCH | Two threads in disconnect() at once | FIXED | 722540d02d |
| 5 | 4 | WARNING | SignInHttpTest.kt:130 | BRANCH | 1 s bound could flake | FIXED | b2eede5cc8 |
| 6 | 4 | WARNING | SignInHttp.kt:128-134 | BRANCH | Disconnect waits on a saturated IO pool | FIXED | b2eede5cc8 |
| 7 | 5 | WARNING | SignInHttp.kt:146-151 | SELF | Claimed the disconnect catches a post-check cancel | FIXED | cacc5f543d |
| 8 | 5 | WARNING | SignInHttp.kt:23-25 | SELF | Claimed every call whose screen is gone ends | FIXED | cacc5f543d |
| 9 | 6 | WARNING | SignInHttpTest.kt:118 | BRANCH | CI evidence needed for the test | DEFERRED | Met: 51155849763 green, 51155857911 red |
| 10 | 6 | WARNING | SignInHttpTest.kt:120 | BRANCH | Call left running when the wait times out | FIXED | e392b68873 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] NativeSignInScreen.kt: the withContext(Dispatchers.IO) wrappers stay; the key work needs them (iterations 1, 2)
- [NIT] SignInHttp.kt:98: no test isolates the ensureActive() arm in guarded (iteration 1)
- [NIT] SignInHttpTest.kt:127: isCancelled adds little beside the answer and timing checks (iteration 3)
- [NIT] SignInHttp.kt:157: success path hops to an IO thread for the disconnect (iterations 5, 7)
- [NIT] SignInHttpTest.kt:120: answered is a plain captured var, ordered by the join (iterations 2, 5)
- [NIT] SignInHttp.kt:23: KDoc could say the disconnect applies once connected (iteration 7)
- [NIT] SignInHttpTest.kt:117: no test cancels during a POST body write; bodies are a few hundred bytes (iteration 7)

### Strengths (across all iterations)
- The watcher starts UNDISPATCHED, so it is in place before any byte is sent (iterations 1, 3, 7)
- guarded rethrows CancellationException and checks ensureActive() before mapping an error, so a cancelled caller never gets -1, TIMED_OUT or KEY_NOT_KEPT (iterations 1, 3, 5, 7)
- The test holds a real socket, waits on a flag rather than a sleep, and checks the cancel, no answer, timing and the server-side close (iterations 2, 4, 6)
- The plan names what it does not cover and its weakest premise (iterations 2, 6, 7)
