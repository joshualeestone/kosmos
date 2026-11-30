---
pre_challenge: true
method: challenge-loop
branch: regbg
diff_hash: 4cd48ca2f5236825bdbe860e7af2065a42542477ab747ccd2271523bcf5fe162
validation: full local validation of 97b886d701 through queued-heavy (node 32,363 tests 0 fail; shell shards 1-4 green); later commits add only plan files
subdir_audit: passed
timestamp: 2026-11-30T05:19:37Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1 (blind subagent reviewer, CTO lens). A second round was not run: the weekly allowance is near its limit (Splinter 21:58), and each review-1 fix has its own measured mutation.

#### Iteration 1
- Reviewed 9bcad13ebb. BLOCKER: 0.
- WARNING W1: win32signin awaits the person environment twice (openSigninPageOnce, then openInDefaultBrowser), so a slow PowerShell made the page wait up to 16 s. Fixed: an open waits on a read once (slot.waitedOut); later opens use the list until it ends.
- WARNING W2: while a slow read ran, every open waited the full 8 s (before, one timeout was cached for a minute). Fixed by the same wait-once rule.
- WARNING W3: a test seam left a running read able to write into the next test's cache. Fixed: a generation the seams bump; an abandoned read writes nothing.
- NIT N1: a lost race left lastPersonEnvRead null, so a red said "null". Fixed: "still running after N ms".
- NIT N2: a read that never settles kept the slot forever. Fixed: dropped at the cap (60 s + 5 s), cached as failed.
- NIT N3: the real PowerShell kill limit (readCapMs) has no test off Windows. Accepted; the Windows arm in childenv.win32-8369 runs the real read.
- NIT N4: no arm for a slow read that fails. Fixed: new arm.

#### Mutations (measured)
- A read that outlives the wait discarded (the old behaviour): the slow-read arm reds.
- The wait-once skip removed: the "next open does not wait again" arm reds.

#### Local runs
- The 9 files naming childenv or its seams, plus engine.reachable, tmpscope-first-9104, windows-tests-1777 and the win32 guards: 321 tests, 0 fail.
