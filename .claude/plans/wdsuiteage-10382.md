# wdsuiteage-10382: no test file is older than its suite

**Card:** kosmos#10382. On a GitHub Linux runner (PR #9983, run 47876231150, job 146896740251) the per-file watchdog
(#6668) stopped web.agypoolcard-4588.test.js as "TIMED OUT after 30 min" at 19:01:05Z, 9 minutes after the shard
started at 18:52:10Z. Every test passed; the job went red on the watchdog alone.

**Call.** The watchdog keeps its own record of the files it has seen (keyed on the pid alone, kept only while the pid is
still a child of node: Linux ps recomputes lstart from the boot time, which a clock step moves, so a pid@lstart key
could change under a running file and restart its count), and the time of each good ps snapshot (bash's SECONDS, taken just before
it). A file missing from the previous good snapshot started after that snapshot was taken, so its age is held to the
smaller of ps's etime and the time since then, plus a second for SECONDS' grain. That bound does not depend on how long
a look took (a TERM grace can stretch one by seconds). Before the first snapshot the start point is the look before
the one that found node --test (or, on the first look, the runner's SECONDS before it started the loop), since node
had not started then. A snapshot that comes back empty (ps failed) changes neither the record nor the snapshot time
and reads no file as old. When etime exceeds the bound by more than a minute the run prints one line per process:
"run-tests: ps reads <file> as N s old, but it has run at most M s in this suite; holding it to that (kosmos#10382)".
That line is the evidence the card lacks. A real hang is still stopped on time, because the bound is never smaller
than the file's true age, so whenever ps is right its etime is the smaller of the two.

**Rejected:**
- Finding the cause first (clock step, an older child under this node, an etime format). Nobody can reproduce it, and
  the guard is right for all three: a file cannot be older than the watchdog has seen it run.
- Keying the record on pid and lstart (round 3: Linux ps recomputes lstart from a boot time that a clock step moves).
- Holding a file to one tick past when the watchdog first saw it (the second version). Review round 2: a long look
  (a TERM grace) makes that smaller than the truth, and one failed ps wiped the record.
- Holding a file to the suite's age (the first version). Review round 1: it protects a file only while the whole suite
  is younger than the limit, and shards can run longer than that. The per-file count holds for any run length.
- The Windows watchdog (rt_wd_loop_win). Its age comes from powershell's CreationDate, not ps, and the card is a Linux
  run; left as is.

**Weakest premise:** that the incident's wrong etime came from ps, not from a wall-clock step. bash's SECONDS is wall
clock too, and an older procps computes etime from a cached boot time, so a forward step can raise both the count and
etime together; the cap does not cover that cause (no worse than before this change). The log's own timestamps showed
9 minutes, which argues against a step there. The bound also assumes every miss is real: a pgrep that fails to list a
running node, or a ps snapshot that is partial but not empty, can make a bound smaller than the true age by the length
of the miss (a hang stopped late, never early). A backward wall-clock
step of X seconds makes the count X short, which delays a real hang's stop by X; that case prints the mismatch line,
so it is visible. Reasoned, not measured: the pid-only key under a clock step (no test steps the clock), and that
node --test starts after the runner hands the loop its SECONDS. The long-suite arm's "outlasted the limit" control
times the whole runner, startup included; node --test alone ran about 20 s against 14.

**Tests** (tools.run-tests-file-timeout-6668.test.js): a fake ps first on the inner runner's PATH reads every process
as a day old for the watchdog's etime query only (every other ps call passes through).
- A quick file under the limit stays green and the mismatch line prints exactly once. Red with the cap taken out: a
  false TIMED OUT, the card's shape.
- Five quick files run one at a time (a node on the inner PATH adds --test-concurrency=1 and execs the real one), so
  the run lasts past the limit while no file does: none is stopped. Red when every file is measured from the run's
  start, the suite-age bound this replaced; the arm also asserts the run really outlasted the limit.
- Control: a hanging file is still stopped with the same ps.
Every arm asserts the fake ps was asked. Measured on this Mac (macOS ps and awk); the Linux path (procps ps, mawk or
gawk) is reasoned from the same POSIX awk and ps -o fields, and Linux CI runs this file. Not tested: a failed ps
snapshot (reasoned from the code: it keeps the record and reads nothing as old).
