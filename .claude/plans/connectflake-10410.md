# connectflake-10410: connect.test.js '#727 item 4 re-arms the expiry' on a stalled Windows runner (kosmos#10410)

**Cause.** The test races real time: it submits a code at about 1500 ms and reads the state once, about 1750 ms
later, expecting not-stuck because the 2500 ms clock was re-armed at the submission. The failed Windows run took
7157 ms against about 3300 planned, so the runner stalled for seconds; past 2500 ms after the re-arm, STUCK is the
correct answer, and the fixed checkpoint read it as a broken reset. Renet's re-run of the same job at the same head
passed (12-07 16:42).

**Call.** Keep real time (connect.js has no clock seam, and adding one only for a test widens production code). Each
attempt records when it reached the paste prompt, when the code went in and when the state was read, and is judged
only when its timing can tell a reset from none: the code went in inside the original window, the read came inside
the reset window (measured from the submission, which is no later than the re-arm), and the read came after the
original window ended. An attempt that misses any of these, or whose start() could not reach the paste prompt before
until()'s 3000 ms deadline, is run again; three in a row skip with the timings. A second test makes the first attempt
land late on purpose (submitting 2700 ms after the paste prompt, so the code is refused) and asserts the second attempt is the judged one.
A start() that misses until()'s 3000 ms deadline is given 10 s more: if it then reaches the paste prompt, or went
STUCK there by the abandoned sign-in expiry (the paste screen, "so it expired"), it was a stall and the attempt runs
again; anything else, STUCK for another reason included, is thrown with the phase and reason (a real failure, red). An expiry is accepted as a stall only after the window has passed, so a clock that expires
too soon is red. A judged attempt that reads not-STUCK also needs a tick that read the pane after the original window ended, so a stall
over exactly that stretch cannot hide a missing reset. A start() that becomes slow (over 3 s to the prompt every
time) would skip rather than fail; the skip message carries the timings.
The retry test covers only the late-submit arm; the start-stall arm is reasoned, not exercised. A
broken reset reads red on any attempt that is judged.

**Rejected:** widening the margins again (the run stalled by about 4 s; any fixed margin loses to a larger stall);
a clock seam in connect.js (production change for a test); retrying on failure (would hide a real broken reset).

**Weakest premise:** that a skip on a stalled runner is acceptable rather than lost coverage. The other runners
(macOS, Linux, a healthy Windows run) judge it every time, and the skip message carries the timings, so a runner that
always stalls shows up as a run of skips rather than a silent pass.
