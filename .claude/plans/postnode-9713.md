# postnode-9713: run the shell part after a dismissed node red

Card: kosmos#9713. Found by the #9703 challenge loop; pre-existing since #2006.

## The gap
`tools/run-tests.sh` runs its shell part (test:shell, the browser-check gates) only when node exited 0. When the cut's
step-3 suite is red in node and every failing file passes alone, `kosmos_isolation_rerun_verdict` dismissed the red and
the cut went on, so test:shell never ran in that cut. The fail-0 path (no file named) re-runs the whole `yarn test`
gate and had no such gap.

## Call
After the file-by-file path dismisses every failing node file, `kosmos_shell_part_rerun_verdict` runs
`KOSMOS_TEST_PART=shell KOSMOS_TEST_PART_LOCAL=1 KOSMOS_SHELL_PARALLEL=1 bash tools/run-tests.sh` in the repo (one shard,
pinned in the command rather than inherited from the cut's export), and the cut goes on only on a
green. Attempts come from KOSMOS_SUITE_RERUN_MAX (default 1), the existing operator setting for the whole-gate rerun.
A node file that stays red aborts first, so a lost cut does not also spend the shell part's time.
The command has a test seam, KOSMOS_SHELL_RERUN_CMD, which release.sh refuses in a cut like KOSMOS_SUITE_RERUN_CMD
(#5932): a leftover `=true` would ship an untested shell part.
`KOSMOS_TEST_PART_LOCAL=1` is scoped to that one command, so #5934's refusal of a narrowed cut suite still holds.

## Rejected
- Falling through to the whole-gate rerun (`yarn test` again). It re-runs node with its file parallelism intact: the
  self-contention the file-by-file path exists to remove, so it would abort cuts the node rerun just proved clean.
- Reusing KOSMOS_SUITE_RERUN_CMD as the seam. It would make every dismissal arm in the test run its seam twice for
  two different meanings, and a seam that means two things cannot be refused precisely.

## Cost (measured)
One real attempt of the default command through the guard, on this Mac at d65e66dd50 (12-02, a queued machine turn):
336 of 336 shell commands, green, **2952 s (49 min)**. That is longer than #5907's 30 to 36 min for a whole cut suite,
because the part runs one command at a time (KOSMOS_SHELL_PARALLEL=1). So every file-by-file dismissal now adds
about 49 min to the cut.
Claim renewals: in a parallel cut, 3 and 3b are one step, already about 67 min, and #5134's renewer stops after 12
renewals (about 2 h) per step. So release.sh restarts the renewer just before the rerun
(`_cut_renew_restart_if_ours`), and the rerun stretch gets its own 2 h. Unlike step(), it re-claims only a claim that is
still ours or none: a claim another run took while ours had lapsed is left alone and no renewer starts (the rerun's
run-tests.sh then queues behind it, the safe side; if that queue gives up, the attempt prints no shell-shard start line
and is reported as "did not start", route shell_part_not_started, not as a red shell part). The shell-part budget is
held to 2 attempts (98 min) so it fits those 2 h.
A red shell part tells the operator to re-cut, not to raise KOSMOS_SUITE_RERUN_MAX. Like the suite's own shell stage,
the part has no time limit (run-tests.sh's file watchdog covers node files only).

## Measured end to end
The same run above is the integration the guard's tests stub: the real `KOSMOS_TEST_PART=shell KOSMOS_TEST_PART_LOCAL=1
KOSMOS_SHELL_PARALLEL=1 bash tools/run-tests.sh` printed `shell-shard 1/1: 336 of 336 test:shell commands` and
`shell-shard 1/1: all 336 passed`, the guard's count from `list 1 1` was 336, and the verdict was green (rc 0). This
also measures the weakest premise below: with the inherited part variables, all 336 shell commands passed.

## Proof it ran
Exit 0 alone is not trusted. A cut runs the part as one shard, and the real command must also print
`shell-shard 1/1: all N passed`, where N is the count `node tools/shell-shard.js list 1 1` gives in the repo (so a
summary printed by a nested run inside a shell test cannot stand in), read from this attempt's own bytes of the log.
The exit status is checked first, so a red leak guard or browser-check gate after a green shell-shard stays red. An
empty seam runs the real command and is held to the proof too. No count, no run.

## Output
The shell part never ran in the suite, so its red is new information the suite log does not hold. Every attempt is
written straight into `<suite log>.shell-part.log` as it runs (so it survives an interrupted cut); the abort names it,
and release.sh removes it with the log when the cut goes
on (on an abort it stays, like the log). Because it is removed on a green, the cut-suite-runs audit line now carries
`route=` (files_then_shell, shell_part_red, shell_part_not_started, whole_gate or node_files), from `kosmos_isolation_rerun_route`, which reads
the fixed opening line of each rerun function, so a cut's record says whether the shell part ran.

## Weakest premise
That the shell part run with KOSMOS_TEST_PART=shell is the same set run-tests.sh would have run after a green node in
the cut. It is the same code path (the `elif` after node, with NODE_STATUS 0 because node is skipped, then both leak
guards and both browser-check gates), measured by reading run-tests.sh, not by a cut. The commands match; the
environment does not quite: the shell tests inherit KOSMOS_TEST_PART=shell and KOSMOS_TEST_PART_LOCAL=1, which a whole
run does not export. Every nested run-tests.sh in the shell tests pins its own part, and CI already runs them with
KOSMOS_TEST_PART=shell exported. The part also runs as `bash tools/run-tests.sh`, not `yarn test` (which is exactly
that command), so the shell tests see no yarn PATH entry or npm_* variables; a difference there can only redden (a nested real release.sh, which refuses both names under #5934, sees the same
refusal there). A red from contention here aborts (the safe direction) rather than dismissing.

## Not in scope
- #9708 (a leak-guard red beside a contention node red): the shell-part run includes the leak guards for its own run,
  but not for the node run that was dismissed.

## Tests
- `tools/test-cut-rerun-guard.sh`: the shell part's verdicts (red after dismissal aborts with a green control; runs in
  the repo; not run after a real node red or on the whole-gate path), the proof (exit status first, exact count from
  shell-shard's list, this attempt's bytes only, empty seam held to it, no count aborts), attempts (2, default 1,
  more than 2 held to 2), the default command's variables, the kept log, the route for each path from real verdict
  output, errexit safety, and release.sh's refusal, log removal order and wiring.
- `tools/test-cut-claim-renew-5134.sh` arms 9 and 10: the mid-step restart replaces the renewer and keeps renewing
  our claim, and leaves a foreign claim alone with no renewer.
- Mutants (each by hand: edit, run the test, restore from a copy): dropping the shell-part call, the release.sh
  refusal, the part variables, the proof check, the byte offset, the exact count, the empty-seam rule, the foreign
  check, the 3-attempt hold and the route's exit-status split each turned at least one arm red.
