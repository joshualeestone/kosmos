# wdsuiteage-10382: no test file is older than its suite

**Card:** kosmos#10382. On a GitHub Linux runner (PR #9983, run 47876231150, job 146896740251) the per-file watchdog
(#6668) stopped web.agypoolcard-4588.test.js as "TIMED OUT after 30 min" at 19:01:05Z, 9 minutes after the shard
started at 18:52:10Z. Every test passed; the job went red on the watchdog alone.

**Call.** The watchdog keeps its own record of when it first saw each file (bash's SECONDS, keyed on pid and start
time like the rest of the loop, and only for files still running). A file was running at most one tick, plus a second
for SECONDS' grain, before the watchdog first saw it, so its age is held to the smaller of ps's etime and that count.
When etime exceeds the count by more than a minute the run prints one line per process: "run-tests: ps reads <file> as
N s old, but it has run at most M s in this suite; holding it to that (kosmos#10382)". That line is the evidence the
card lacks: the next time it happens the log says which ages disagreed. A real hang is still stopped on time, because
the count is never smaller than the file's true age, so whenever ps is right its etime is the smaller of the two.

**Rejected:**
- Finding the cause first (clock step, an older child under this node, an etime format). Nobody can reproduce it, and
  the guard is right for all three: a file cannot be older than the watchdog has seen it run.
- Holding a file to the suite's age (the first version). Review round 1: it protects a file only while the whole suite
  is younger than the limit, and shards can run longer than that. The per-file count holds for any run length.
- The Windows watchdog (rt_wd_loop_win). Its age comes from powershell's CreationDate, not ps, and the card is a Linux
  run; left as is.

**Weakest premise:** that bash's SECONDS and the runner's log clock agree. Both are wall clock on the same VM, and the
log's own timestamps showed 9 minutes, so a forward clock step would have shown in the log too. A backward wall-clock
step of X seconds makes the count X short, which delays a real hang's stop by X; that case prints the mismatch line,
so it is visible.

**Tests** (tools.run-tests-file-timeout-6668.test.js): a fake ps first on the inner runner's PATH reads every process
as a day old for the watchdog's etime query only (every other ps call passes through).
- A quick file under the limit stays green and the mismatch line prints exactly once. Red with the cap taken out: a
  false TIMED OUT, the card's shape.
- Four quick files run one at a time (a node on the inner PATH adds --test-concurrency=1 and execs the real one), so
  the run lasts past the limit while no file does: none is stopped. Red when every file is measured from the run's
  start, the suite-age bound this replaced; the arm also asserts the run really outlasted the limit.
- Control: a hanging file is still stopped with the same ps.
Every arm asserts the fake ps was asked. Measured on this Mac.
