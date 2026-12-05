---
pre_challenge: true
method: challenge-loop
branch: workers-8909
diff_hash: b98a44459b6aa8c330557c4135da7dda3c12afc68c531b4f812ef1c3c10cfcc7
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo type-check step; validated instead by running server.test.js, the #8909, service-worker, launcher, header-sensitive server and policy test files with the no-schtasks preload, listed below, and verify-launcher.ps1)
subdir_audit: passed
timestamp: 2026-12-05T12:42:28Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7 (a fresh blind reviewer each round, given the diff, the plan and the card)
**Converged:** Yes. Round 7 found nothing above NIT; its NITs are fixed.

#### Iteration 1
- [BLOCKER] the DevTools route (Network.setBlockedURLs) does not block WebSocket handshakes (Chromium's WebSocket connect path never reads the blocked list) and does not reach worker targets: the window would claim a block it does not have. FIXED by a design change: the route is dropped; WebSockets are covered from the board side (a Content-Security-Policy).
- [BLOCKER] a window opened in Connect mode never loaded the board (the wait for the block). FIXED: gone with the route.
- [WARNING] the #1118 interface registry failed (ICoreWebView2_22 missing, attribute order). FIXED: regenerated from WebView2.h in house style and registered.
- [WARNING] the wait had no timeout. FIXED: gone with the route.
- [NIT] ws://x@127.0.0.1 slipped the patterns. Moot (the route is gone).

#### Iteration 2
- [BLOCKER] the policy was on GET / only: any other same-origin reply (the manifest, a JSON route, a 404) could be opened in a frame or popup and connected from. FIXED: set first in the request handler, on every reply.
- [WARNING] worker filters unproven live. KEPT as a stated limit: the rig is parked per Splinter's ruling (b) until a release carrying #10011 is installed and its task check passed.
- [WARNING] a silent fallback to the document filters. FIXED: a debugger-stream note with the HRESULT.
- [WARNING] the Mac app and a plain browser are only partly covered. KEPT as a stated limit; raised to the orchestrator, who had it carded as #10049 (detail held privately).
- [NIT] a brittle premise test. FIXED. [NIT] an old cached page without the policy. FIXED in iteration 3.

#### Iteration 3
- [BLOCKER] the service worker's offline copy of '/' could be forged through Cache Storage and served with no policy while the board is down. FIXED: anything served from the cache on an http page gets the policy.
- [WARNING] Node's own 400/431 never reach the handler. FIXED: a clientError handler with the policy.
- [NIT] a stale launcher comment; [NIT] the premise test missed sendBeacon/XHR. FIXED.

#### Iteration 4
- [WARNING] the clientError reply could be written into a reply already being sent. FIXED: only when none has started.
- [WARNING] the socket was never destroyed (half-open server). FIXED.
- [NIT] 413 for chunk-extension overflow; Node's 417; the cached policy replaced rather than kept. FIXED (ours is added as a separate policy, so a forged loose one cannot loosen it).

#### Iteration 5
- [WARNING] the "reply already under way" guard was untested (a pipelined request cannot reach it over a real socket). FIXED: the handler is called directly in the test.
- [NIT] two comments overclaimed; [NIT] an opaque cached copy threw. FIXED (refused as a network error).

#### Iteration 6
- [WARNING] page script can send the forwarding headers itself, so a cacheable reply (the manifest, an icon, an avatar) fetched with one went out without the policy and could sit in the HTTP cache to be opened later as a document. FIXED: the policy is on every reply, lifted only for the forwarded page, which is no-store.
- [WARNING] the reverse-proxy comment was wrong over https. FIXED; recorded as a stated limit.
- [NIT] a doubled identical policy in the worker; [NIT] the pipelined block cannot fail. FIXED (comment says it is a smoke test).

#### Iteration 7
- [NIT] the lift on /sw.js did nothing (the worker leaves other origins alone). FIXED: dropped; the test now expects the policy on a forwarded sw.js.
- [NIT] the premise test sees literal URLs only. FIXED (its message says so).
- [NIT] the _22 registry entry is typed into the test. KEPT: it was generated from WebView2.h on this box (work/wt-1118-sdk), and the slot test checks the position of the one real method.
- [NIT] plan numbering. FIXED.

## Validation (this box, rebased on main 7bc1f5090c)
- server.test.js 371/371; server.board-page-connect-8909 (3), web.sw-connect-8909 (6), tools.win-launcher-workers-8909 (2), every tools.win-launcher-*.test.js, web.sw-*, server.sw-718, engine.reachable, fixture-discipline, no-name-refs-3071, win32-separator-guard, windows-coupling-audit-1732, windows-tests-1777: 619/619 before the rebase, 143/143 of the launcher and #8909 files after it.
- Controls and mutations, each failing as stated: the round-1 code (policy on GET / only); the policy on every forwarded reply; a route's own policy overwritten; no clientError handler; end() without destroy; no busy guard; no checkExpectation; the old worker; no opaque refusal.
- verify-launcher.ps1: the committed Kosmos.exe, less its signature, reproduces from the committed KosmosLauncher.cs (signed by sign.ps1).
