---
pre_challenge: true
method: challenge-loop
branch: statusfirst-9672
diff_hash: d59ad95f69fbfed6fc43f9e75a9bc1fc704d33b1d349610efdaf99a011a84a38
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T15:59:27Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

kosmos#9672 slice 3: the first /api/status goes out before the start-up reads and the first tick() takes it once.
Rebased onto main after slice 2 (#9972) merged as b2ab795c53. One blind round, whole branch, no bug.
validation: web.statusfirst-9672.test.js 7/7 on the rebased head; browser-check gate and surface gate both rc=0,
run by hand from the worktree root (the pre-PR selection does not run them). The full web suite runs in CI.

#### Iteration 1: no bug. What it checked
- The first tick cannot wait past its own STATUS_POLL_TIMEOUT_MS: the bundle wait is capped at 1.5 s from load and
  always settles, and the tick's limit aborts the early request (or its body read) through the added listener.
- Only poll 1 takes the early answer, once: tick.seq is never reset, no tick runs at the top level before the
  declaration, and the end-of-script tick is poll 1 in the same task. A page hidden at load still takes it.
- Sign-in pages and 403s take the same !res.ok path; the step-up retry applies only to writes.
- No temporal dead zone: the early block reads only fetch, AbortController, setTimeout and AVATAR_BUNDLE_READY.
- The unit test drives the page's real tick() and early block; the browser check states its own scope.
NITs (left): the test slices the early block up to the next "})();"; poll 1's start time is the tick's, a few ms
after the request; the first paint may wait up to 1.5 s for a slow bundle, by design.
