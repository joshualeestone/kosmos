# wdsuiteage-10382: no test file is older than its suite

**Card:** kosmos#10382. On a GitHub Linux runner (PR #9983, run 47876231150, job 146896740251) the per-file watchdog
(#6668) stopped web.agypoolcard-4588.test.js as "TIMED OUT after 30 min" at 19:01:05Z, 9 minutes after the shard
started at 18:52:10Z. Every test passed; the job went red on the watchdog alone.

**Call.** The watchdog notes the time it starts (bash's SECONDS, before node --test starts, so it bounds every file's
age from above) and holds a file's age to the smaller of ps's etime and that suite age. When etime exceeds the suite
age by more than a minute it prints one line per process: "run-tests: ps reads <file> as N s old, but this suite
started M s ago; holding it to the suite's age (kosmos#10382)". That line is the evidence the card lacks: the next time
it happens the log says which ages disagreed.

**Rejected:**
- Finding the cause first (clock step, an older child under this node, an etime format). Nobody can reproduce it, and
  the guard is right for all three: a file cannot be older than the suite that started it.
- Tracking first-seen time per pid in the loop. A tighter bound, but state in a shell loop for a case the suite age
  already covers.
- The Windows watchdog (rt_wd_loop_win). Its age comes from powershell's CreationDate, not ps, and the card is a Linux
  run; left as is.

**Weakest premise:** that bash's SECONDS and the runner's log clock agree. Both are wall clock on the same VM, and the
log's own timestamps showed 9 minutes, so a forward clock step would have shown in the log too. If SECONDS also
jumps, the guard does not help (and the line does not print), which is no worse than today.

**Tests** (tools.run-tests-file-timeout-6668.test.js): a fake ps first on the inner runner's PATH reads every process
as a day old for the watchdog's etime query only. A quick file under the limit then stays green and the mismatch line
prints exactly once (red with the cap taken out: a false TIMED OUT, the card's shape). Control: a hanging file is still
stopped at the limit with the same ps. Both arms assert the fake ps was asked. The file: 19 of 19 on this Mac.
