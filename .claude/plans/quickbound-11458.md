# quickbound-11458: the quick-check bound times the check, not the probe process (kosmos#11458)

## Problem
tools.win-launcher-reproof-6882.test.js asserted `Date.now() - t0 < 2500` around a whole probe process (a compiled
C# exe started by execFile). The quick check itself gives up at ReuseQuickCheckMs (1500 ms); a Windows runner slow
to start the process measured 6545 ms on PR #11450 (run 50217753103) and failed a test the PR did not touch.

## Change
- The probe gains a `checktimed` case: it runs the same CheckBoardBeforeReuse with ReuseQuickCheckMs and prints the
  result and the check's own elapsed milliseconds (Stopwatch), so the process start is outside the measurement.
- The test asserts the result is NoAnswer and the check's own wait is a whole number under 2500 ms, the busy board's
  delay. A check that waited for the board would still cross it (and read Proved).

## Rejected
- Scaling the bound by KOSMOS_TEST_TIME_SCALE: it is a "must be fast" bound; scaling it weakens the claim instead of
  removing the noise.
- Making the board slower: the outer timing would still include process start, only with more room.

## Weakest premise
That CheckBoardBeforeReuse is the whole of the window's wait. The real launcher calls it on the window thread; the
probe measures the same call. Only Windows CI can run this test (it compiles C#); the Mac skips it.

## Review 1
- Fixed: the timed call still carried the first call's loading (the launcher class, the HTTP code). The probe now runs
  the same check once untimed, then times the second.
- Deferred: a check overshooting 1500 ms by under 1000 ms passes, as before; only a full wait for the board crosses
  the bound, and that also reads Proved.
- The failure message prints the whole probe output.
