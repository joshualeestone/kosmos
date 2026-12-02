# postnode-9713: run the shell part after a dismissed node red

Card: kosmos#9713. Found by the #9703 challenge loop; pre-existing since #2006.

## The gap
`tools/run-tests.sh` runs its shell part (test:shell, the browser-check gates) only when node exited 0. When the cut's
step-3 suite is red in node and every failing file passes alone, `kosmos_isolation_rerun_verdict` dismissed the red and
the cut went on, so test:shell never ran in that cut. The fail-0 path (no file named) re-runs the whole `yarn test`
gate and had no such gap.

## Call
After the file-by-file path dismisses every failing node file, `kosmos_shell_part_rerun_verdict` runs
`KOSMOS_TEST_PART=shell KOSMOS_TEST_PART_LOCAL=1 bash tools/run-tests.sh` in the repo, and the cut goes on only on a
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

## Cost
CI shell shards on main on 12-02 took 19 to 26 min (macOS shard 12 to 17). Every file-by-file dismissal now holds the
box that long. That is the price of a shell part that has actually run; before, those cuts shipped it untested.

## Weakest premise
That the shell part run with KOSMOS_TEST_PART=shell is the same set run-tests.sh would have run after a green node in
the cut. It is the same code path (the `elif` after node, with NODE_STATUS 0 because node is skipped), measured by
reading run-tests.sh, not by a cut. A red from contention here aborts (the safe direction) rather than dismissing.

## Not in scope
- #9708 (a leak-guard red beside a contention node red): the shell-part run includes the leak guards for its own run,
  but not for the node run that was dismissed.

## Tests
`tools/test-cut-rerun-guard.sh`: shell red after dismissal aborts (with a green control), runs in the repo, not run
after a real node red, not run on the whole-gate path, attempt budget and its default, the default command's
variables, errexit safety, and release.sh's refusal (exported, empty, clean control). Mutants: dropping the call
(7 reds), dropping the refusal (2), dropping the part variables (1).
