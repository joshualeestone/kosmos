# nomacdata-9889: a pull request that changes only named data files takes no hosted Mac for the shell job

Card: kosmos#9889 (fix 2 of the ranked list in the 2026-12-06 measurement comment).

## Why

Measured 2026-12-06, 14:00 to 20:35 CST, from the Actions API:

- The five hosted Macs were busy for 392 of 395 minutes. A job that got one had waited a median of 126 minutes.
- `suite (shell macOS)` is the one suite job that always takes a hosted Mac (never the self-hosted ones, #4601).
- A pull request that changed two What's New files and two plan files waited 4 h 54 min for that one job, and the
  release cut waited on that pull request. A second, one line in a list file, was still waiting at the read.

## What changes

- `tools/ci-no-mac-shell.sh` (new): given the base ref and the head sha, prints `skip` when every path the pull request
  changes is a NAMED file, and nothing on any doubt. Names, not extensions:
  - `.claude/plans/<plain name>.md`
  - `release/whats-new-pool.json`, `web/whats-new.json`
  - `tools/node-macos-only.txt`
- `tools/ci-suite-matrix.js`: a second argument of exactly `skip` leaves the macOS shell entry out, in either shape.
- `.github/workflows/test.yml`, scope job: on a pull request, runs the BASE branch's copy of the decider; on `skip`
  the matrix it writes has no macOS shell entry. Repo variable `KOSMOS_CI_NO_MAC_SHELL=off` turns it off, and so does any value but `on` (review after the rebase of 12-07: a mistyped `OFF` must not leave it on). A push to
  main never asks. The row counts that refuse a wrong matrix now depend on the shape asked for.
- `tools/ci-tree-reuse.sh`: main's push run never reuses the verdict of a run that had no `suite (shell macOS)` job,
  so main still runs that job on the merged tree (review round 1 found that it would have reused one).
- The required check `test` is unchanged: the job is absent from the matrix, not skipped, so `suite` succeeds when
  every job it has passed.

## How the names were chosen

The macOS shell job runs the 30 commands of `tools/shell-macos-only.txt` and the syntax-only checks (148 on main; 149 here, with the new script's).

- The syntax checks read shell files. No named file is one.
- Each of the 30 tests was searched for the named files and for lines that walk or copy the tree:
  - `tools/test-release-detached.sh` names the pool, and writes its own under a temp tree.
  - `tools/test-launchagent-leak-guard-3011.sh` searches the whole tree for the prefix the LaunchAgents guard reserves, leaving
    `.claude/plans/` out. The decider therefore refuses a named data file that holds that word.
  - Six name `tools/run-tests.sh`: as text they assert on, or as a fixture command line. None runs the suite.
- A workflow file is NOT named: node tests and shell tests read workflows.

## Found after the pull request opened (fix 3's review, round 2)

The decider and its test spelled the reserved word, and `tools/test-launchagent-leak-guard-3011.sh` counts every
tracked file that does. That test runs only in the macOS shell job, which `tools/pre-pr.sh` does not run, so three
review rounds and the pre-PR run missed it. Both files now build the word from two pieces, and a test fails if either
spells it.

## Not done here

- Fix 3 (the job only when the pull request touches what it tests) and fix 4 (no more Macs for a run already red) are
  their own pull requests.
- The iPhone and browser workflows are path-filtered already.

## Weakest premise

The named list is a reading of the tests as they are today. A new macOS-only test that reads one of the named files
makes it wrong. The new test file fails when a macOS shell test names a named file or `.claude/plans`, which catches the direct case; a
test that reaches one through another script is caught only by main's run after the merge.

## Reverse

One commit, or the variable.
