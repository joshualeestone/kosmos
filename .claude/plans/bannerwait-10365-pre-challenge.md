---
pre_challenge: true
method: challenge-loop
branch: bannerwait-10365
diff_hash: 7910c6d64357c18bd7e8bedcff6562c98786e0a3adb41644fe7fb8fe4938c91a
validation: the 20 test files that require test-support/board-child (105 tests, 0 fail) and the five tree guards (38 tests) on a828311654; test-support.board-child.test.js 11 of 11 and the four boot tests that use whyNoBanner on the final head. The whole suite and the Windows job run in CI on the pull request.
subdir_audit: passed
timestamp: 2026-12-07T15:23:52Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes, at iteration 3 (no BLOCKER, no WARNING; two NITs, not taken).
**Total findings:** 3 WARNINGs, 9 NITs. **Fixed:** 3 WARNINGs, 5 NITs | **Deferred:** 4 NITs (in the plan's "Not in this change" or below).

Each round was one blind reviewer, read-only, alternating Opus and Sonnet.

#### Iteration 1 (Opus, the whole branch at a828311654)

- [WARNING] board-child.js: a board that exited while a grandchild held its pipes reported 'timeout' (measured: exit 7
  read as "no start line after 801 ms"). FIXED in 7d8df68c3a: the timer checks the board's own exit first.
- [NIT] the message printed the constant, not the limit used. FIXED: the result carries timeoutMs.
- [NIT] a board killed by a signal read "code null". FIXED: the result carries signal and the message names it.
- [NIT] the doc comment omitted code. FIXED.
- [NIT] mutations M1 (close always exit), M2 (timer ignores the banner), M3 (code read after the stop) survived the
  tests. FIXED: new arms for banner-then-exit during the settle, a settle longer than the limit, held pipes, a signal;
  the timeout arm asserts code null. Each mutation, and the timer ignoring the board's own exit, now turns a test red.
- [NIT] three other Windows callers (you-refresh, reports-refresh, projects-refresh) use runUntilBanner without
  whyNoBanner. DEFERRED: in the plan's "Not in this change".
- [NIT] the off-Windows 8 s is not scaled by KOSMOS_TEST_TIME_SCALE. DEFERRED: windows-tests.js never sets the scale,
  so scaling would not have helped this card; in the plan.

#### Iteration 2 (Sonnet, the whole branch at 7d8df68c3a)

- [WARNING] the timeout and settle arms waited 300 to 400 ms, less than a cold node start on a loaded Mac or a hosted
  Windows runner. FIXED in b4d4103e5d: 2000 ms (settle 4000 ms), held pipes 2500 ms with a 6 s grandchild.
- [NIT] the held-pipes arm's 800 ms margin. FIXED with the above.
- [NIT] the banner-then-exit arm did not check its title. FIXED: it asserts the board's exit code 4.
- [NIT] the pipes keep the file alive a few seconds after its last test. Not a leak; not taken.

#### Iteration 3 (Opus, b4d4103e5d)

No BLOCKER or WARNING. Every time relation in the changed arms has about 500 ms or more of margin on a 1.5 s child
start; a simulated 1.5 s start passes 11 of 11, 2.1 s fails the arms it should. Each mutation still fails its test,
and the new exit-code assertion is live. Two NITs not taken: a 4 s grandchild would cut about 2 s of file time; the
Windows per-test limit (60 s) is far above the slowest arm.
