# scanwait-10301: the "never answers" test's 50 ms also timed the worker's start

## Why
Baron's merge-pool probe of #10270 on main 6ba7b85465 (19:39 CST 2026-12-06, load 12.25 on 12 cores, time-scale
1.95x) red "#10088: a worker that never answers is ended after the wait" with "the first file waited, then was left
out". The off-thread scanner's timer starts when a file is queued and covers the worker's start: a worker not ready
when it ends counts as never started, and the file is scanned on the board's thread and KEPT (review 7 of #10088, by
design). The test used scanWaitMs 50, less than a loaded Mac takes to start a worker thread.

## Change
engine/dataexport-10088.test.js: that one test waits 2000 ms. The product is unchanged. The test "a worker that never says it
is ready is one that cannot start" keeps 50 ms: it gives the same answer at any load.

## Evidence
- Reproduced on a copy: a stub that takes 300 ms to say ready reds the test at 50 ms with the probe's message, and
  passes at 2000 ms.
- The file: 23 pass. The test now takes about 6 s (three files each wait out the timer).
