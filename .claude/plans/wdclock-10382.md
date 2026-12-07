# wdclock-10382: the per-file watchdog trusts its own count, not ps's etime alone (kosmos#10382)

**Card:** kosmos#10382, claimed by April 2026-12-07 13:03 CST.

## What happened (measured from the job log)

PR #9983's Linux suite job 146896740251 (run 47876231150, attempt 2, image ubuntu-26.04 20261129.15.1):
- The shard started at 18:52:10 UTC.
- At 19:01:05 run-tests printed "TIMED OUT after 30 min: web.agypoolcard-4588.test.js", 9 minutes into the shard.
- The file is one pure test. Alone it runs and exits in under a second.

So the watchdog read an age over 1800 s from `ps -o etime=` for a child that could not be that old. Just before that line there were 68 s with no output (18:59:57 to 19:01:05), which fits a runner stall or a clock step. Neither is shown. Why this runner's ps reported that age is not known.

## The call

A file counts as over the limit only when ps's etime says so AND the watchdog has itself seen that process for the limit, counted in its own ticks. Each tick is at least one `sleep $tick`, so the count is a lower bound on the process's real age, and no clock, ps or VM pause can raise it. ps's etime is still required, so the change can only stop a file later, never sooner.

## Rejected

- **Fix the test file:** nothing in it is left open (Angel's correction, and my run: under 1 s alone).
- **Replace etime with /proc/<pid>/stat start time plus /proc/uptime:** that is Linux only (the Mac has no /proc), and it trusts the same kernel clocks the false reading may have come from.
- **Raise the limit:** a ps that reads a day old trips any limit.

## Weakest premise

That the false age came from etime, not from a mis-named process. The file name comes from the stopped process's command line, and the shard was 9 minutes old, so no child of this run's node could truly have been 30 minutes old either way. The tick count covers both causes.

## Cost

A file that truly hangs is stopped later than the limit by up to a tick before its first sighting, plus each tick's ps and awk work, plus any TERM grace spent on another file, plus however much load stretched the sleeps. Seconds at the 30 min default, never earlier.

That ps's etime is still required, so the change cannot stop a file sooner, is reasoned from the code, not tested: a tick-only watchdog would pass every arm. An arm for it would need a hanging file run under a stand-in ps that reports etime 0, at the cost of a long test.

## Built

- tools/run-tests.sh rt_wd_loop: `wt` ticks, all bookkeeping in one awk (no here-doc temp file; a ps that prints nothing keeps the counts), a `seen` map of " pid=<first wt>" covering the current children only (keyed on the pid, not pid@start: a clock step can move the start time ps reports, which would restart the count and leave a hang unstopped; Renet, 13:09), and over the limit = etime >= limit AND (wt - first) * tick >= limit.
- tools.run-tests-file-timeout-6668.test.js: a stand-in ps on PATH rewrites etime to a day in the watchdog's query and logs that it was used. A file under the limit stays green. Mutation (the tick check removed) turns it red.
- A second arm (Renet's): a stand-in ps whose start time moves on every look still sees a hanging file stopped. Keyed on pid@start again, it goes red.
- The Windows watchdog (PowerShell snapshot) is unchanged. It has no ps etime.
