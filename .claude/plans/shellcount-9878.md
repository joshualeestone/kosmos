# kosmos#9878: a cut's log shows the shell part's count beside the node tally

**Done means:** step 3 of a cut prints one line for test:shell under the node tally, on both arms (serial and the
3+3b overlap), read from the suite's own output, and a test fails if step 3 prints the node tally and no shell line.

**Built:**
- `tools/lib/shell-tally.sh` `kosmos_shell_tally <log> <repo>`: sums the shards' own whole-line pass lines
  (`shell-shard i/n: all M passed`, printed by tools/shell-shard.js only after all M passed) against the count
  `tools/shell-shard.js list 1 1` gives, the same total tools/lib/cut-rerun-guard.sh holds a whole-part rerun to.
  One line: "all N of N passed (k shards)", or RED with the shard's FAILED line, or short, or did not run, or the
  due count could not be read. Exit 0 only for all.
- `tools/release.sh`: sources it beside page-failed-list.sh; step 3 calls it right after the node tally grep, where
  both arms meet. It reports only (`|| true`): the suite's exit and the isolation rerun still decide.
- `tools/test-shell-tally-9878.sh` (in test:shell): each outcome, including the ones that must not read as all.
- `tools/test-cut-parallel-region.sh`: the region (run verbatim) prints the count on the serial and parallel arms;
  a control with no shard line in the output prints "did not start". With the call removed, the count arms go red (measured).

**Rejected:** printing the parallel runner's own "ran as n shards ... all green" line: it carries no count, and on a
single-shard run it is absent. Making the line a gate: the card asks for a record, and step 3 already refuses a red
exit; a second refusal on a log-shape question could stop a green cut.

**Also counted:** when node is red and the isolation rerun dismisses it, the shell part first runs inside the rerun
guard (#9713), into `$_suite_log.shell-part.log`; step 3 tallies that log's last attempt (the one the verdict rests
on) before "Continuing the cut". A shell part that never started (no shard's start line) after a red exit is said to have been stopped before
test:shell; one that started and did not finish is said so instead.

**Weakest premise:** that each pass line reaches the log whole at the start of a line. A cut runs test:shell as one
shard (release.sh exports KOSMOS_SHELL_PARALLEL=1), which writes its lines directly; the summing of several shards
serves a plain local `yarn test`. A future runner that prefixes lines would read as "did not run", the safe direction.
