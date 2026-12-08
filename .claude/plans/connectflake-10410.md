# connectflake-10410: connect.test.js '#727 item 4 re-arms the expiry' on a stalled Windows runner (kosmos#10410)

**Cause.** The test races real time: it submits a code at about 1500 ms and reads the state once, about 1750 ms
later, expecting not-stuck because the 2500 ms clock was re-armed at the submission. The failed Windows run took
7157 ms against about 3300 planned, so the runner stalled for seconds; past 2500 ms after the re-arm, STUCK is the
correct answer, and the fixed checkpoint read it as a broken reset. Renet's re-run of the same job at the same head
passed (12-07 16:42).

**Call.** Keep real time (connect.js has no clock seam, and adding one only for a test widens production code). The
test's runner wrapper times what the flow did: its first read of the paste screen (the original clock is armed on
that tick or later), its last read of the pane, and the session kill that going STUCK sends. An attempt is judged
only when its timing can tell a reset from none:
- the code went in inside the original window, measured from the first paste read (so a slow start() is still judged);
- the read came inside the reset window, measured from the submission (no later than the re-arm);
- the read came after the original window ended, measured from reaching the prompt (no earlier than the arm);
- a not-STUCK read also needs a tick that read the pane after the original window ended (a STUCK read needs none:
  STUCK stops the ticks), so a stall over exactly that stretch cannot hide a missing reset.
An attempt that misses any of these is run again; three in a row skip with every attempt's timings.

A start() that misses until()'s 3000 ms deadline gets 10 s more. Reaching the paste prompt, or going STUCK there by the
abandoned sign-in expiry on the code prompt (a "code was entered" reason, so not the browser-arm expiry; the kill a
whole window or more after the first paste read), is a stall and
the attempt runs again. Anything else is thrown with the phase and reason (red), and so is an expiry sooner than the
window (a broken clock). If the kill never reached the runner the stall is not recognised and the test reads red
(a false red, not a false pass). Only a kill after the first paste read is timed: start() also kills any leftover
session before it launches (review round 7 found the stall check reading that launch kill, so it could never pass).
Three start stalls in a row throw (a slow start(), not a stalled runner); the skip is only for timing misses after the
prompt was reached. The worst case, three stalled attempts, is about 40 s against Windows' 60 s per-test limit.

A second test makes the first attempt land late on purpose (submitting 2700 ms after the prompt) and asserts that a
later attempt was judged (judgedOn >= 2, red if the late attempt were judged or firstSleep stopped reaching it). It
covers the late-submit arm; the start-stall arm is reasoned from the code, not exercised. A broken reset reads red on any attempt that is judged (measured: the reset
removed from connect.js, both tests red).

**Rejected:** widening the margins again (the run stalled by about 4 s; any fixed margin loses to a larger stall);
a clock seam in connect.js (production change for a test); retrying on failure (would hide a real broken reset).

**Weakest premise:** that a skip on a stalled runner is acceptable rather than lost coverage. The other runners
(macOS, Linux, a healthy Windows run) judge it every time, and the skip message carries the timings, so a runner that
always stalls shows up as a run of skips rather than a silent pass.
