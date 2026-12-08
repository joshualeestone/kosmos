# macshellrule-9889: the macOS shell job runs only for a pull request that touches what it opens

Card: kosmos#9889, fix 3 of the ranked list. Built on fix 2 (#10312, on main since 2026-12-07); replayed onto main on 2026-12-08, see the end.

## The measurement

2026-12-06, main 6ba7b85465, on a Mac. Each command of the macOS shell shard's list
(`node tools/shell-shard.js list 1 1 mac`) was run on its own, in a plain environment, in a scratch tree, in a folder
the system indexer skips, with each tracked file's access time first set to the year 2000. A read moves the access time
to now; the files that moved were listed after each command.

| control | result |
|---|---|
| nothing run for 30 s | 0 files opened |
| one `cat package.json` | exactly that file |
| a first attempt in an indexed folder | 4,684 files "opened" with nothing running: thrown away |

| what ran | passed | tracked files opened |
|---|---|---|
| 29 of the 30 tests of tools/shell-macos-only.txt | 29 | 81 in all, 2 to 21 each |
| tools/test-launchagent-leak-guard-3011.sh | yes | 4,795: it searches the whole tree for one reserved word |
| the syntax checks | | 146 |
| all but the tree search, together | | 202 of 14,228 |

Where the 202 are: tools/, install/, bin/, .githooks/, native-app/main.swift, 24 engine modules
(reached through require chains), package.json, .github/workflows/test.yml, and one shell file each under android/
and deploy/. None is a node test file, server.js, or a non-shell file under web/, ios/, android/, docs/ or test-support/.

## To measure again

In a fresh checkout placed in a folder whose name ends in `.noindex` (the system indexer otherwise reads every file):

```
node tools/shell-shard.js list 1 1 mac > cmds.txt
reset()  { git ls-files -z | xargs -0 touch -a -t 200001010000; }      # access time into the past, modify time kept
opened() { git ls-files -z | xargs -0 stat -f '%a %N' | awk '$1 > 1000000000'; }
reset; sleep 30; opened          # control: must print nothing
reset; cat package.json >/dev/null; opened   # control: must print package.json alone
# then, for each line of cmds.txt:  reset; sh -c "$line"; opened
```

Setting the access time with `touch` alone (both times to now) does NOT work: a read moves the access time only when
it is older than the modify time. The run takes about 15 minutes and goes through `tools/queued-heavy.sh`.

## The rule

`tools/ci-no-mac-shell.sh` clears a changed file only when it is one of:

- a plain plan file, or one of fix 2's three named files
- `<name>.test.js` at the root or directly in engine/
- `server.js`
- anything under web/, ios/, android/, docs/ or test-support/ that is not `*.sh`

and its mode is a plain file on both sides, and it does not hold the reserved word (now checked on every changed file,
not only the named ones). Anything else runs the job.

Deliberately NOT cleared, though most of it was not opened:
- engine modules that are not tests. At the measured commit only 24 of 485 were opened, but through require chains, which grow without any
  shell test changing. Clearing the other 461 by name would save more (see below) and go stale silently.
- tools/, install/, bin/, .githooks/, the native app, package.json, workflows.

## What it would have saved (all of 2026-12-06 UTC, pull request runs whose changed files are known)

| rule | Mac-minutes of the job that ran | still queued at the read |
|---|---|---|
| this one | 145 of about 740 (20%) | 11 of 38 |
| per-file (the 202 only) | 370 of about 740 (50%) | 18 of 38 |

86 jobs belonged to commits whose pull request I could not map; they are in neither row. The two totals differ by a
minute of rounding. The inputs are Actions API job lists read that evening, not kept in the repo.

## What the measurement did not cover (review 1)

- The job runs that list through `tools/run-tests.sh` in a cut's shape (`AGENT_WORKFORCE_HOME` set, a stand-in cut).
  The 30 tests were measured outside it.
- `tools/run-tests.sh` also runs the browser-check and surface gates, which judge `web/` and `docs/browser-checks/`.
  They have no platform arm and run in every other suite job, so they still judge the change.
- An access time does not move for a read through a clone (`cp -c`, `ditto`) or through git's objects (`git show`,
  `git grep <rev>`, `git archive`), nor for listing names. The reviewer read the 30 tests and the 81 files they opened
  for those shapes: the only real-tree read through git is the reserved-word search, on the working tree, which the
  method does see. Everything else acts on fixture repos.
- A dotfile under a cleared folder (`web/.gitattributes`, say) is cleared like any other file there. No shell test
  was seen reading one.
- "Not a shell file" means "no name ending in .sh". A shell script without that name under a cleared folder is
  cleared. None is syntax-checked today; the test file fails if `test:shell` ever lists one.

## Weakest premise

One measurement, one commit, one Mac. A test that reads a file only on some branch of its logic (a hosted runner's
state, a failure path) was not seen reading it. The margin is the folders: nothing under a cleared folder was opened by
any test, and the folders hold no code the shell tests are about. Main's push run after the merge runs the job on the
merged tree, and never reuses a verdict without it.

## What would change my mind

A red `suite (shell macOS)` on main for a pull request that skipped it. Then: take that folder out of the list, in one
line, and measure again.

## Replayed onto main, 2026-12-08, with the follow-up owed from #10312

Fix 2 (#10312) merged, so this branch was reset to main and its one fix 3 commit replayed. It applied with no
conflict. The four review rounds above were of the stack as it was; the replay and the lines below get their own.

Added, from #10312's review record:
- `tools/ci-plans-only-reuse.sh` no longer reuses a run that had no `suite (shell macOS)` job, or one where that job
  did not pass. Before, only main's reuse refused such a run. The case it closes: a pull request stacked on a feature
  branch changes only a cleared file, runs green with no macOS shell job, is retargeted to main (no run starts), and
  a plan-only push then reused the Mac-less verdict. Also: with the switch `off`, an earlier Mac-less verdict was
  reused for up to six hours.
- The step test now has push and manual-run cases with the switch `on` and empty.
- The decider's comment no longer calls its plan rule "the same rule" as the plans-only reuse.

The query's shape was read against a real green run (47993304493): seven suite jobs, one named exactly
`suite (shell macOS)`. Four mutants of the new check, each red.

Is the 12-06 measurement still true of main? Read, not measured again: since 6ba7b85465 the macOS-only list gained
no test; one test in it changed (test-supervisor-agentbrowser-3633.sh, 12 lines, none naming a cleared place); the
syntax-check list changed, and the test that no syntax-checked file is cleared passes. Weakest premise, as before:
a require chain grown since then inside a file those tests already open.

## Review of the replay, round 1 (Opus), fixed

- WARNING: refusing every Mac-less run as a reuse source made each plan-only push on a pull request this rule clears
  run six suite jobs again, where before it ran none. Fixed with the reviewer's rule: a Mac-less run is a source when
  THIS head would also run without the job. test.yml asks the base copy of the decider about this head, under the
  same switch, and hands the answer to the reuse. The two cases above stay closed: a retargeted pull request that
  carries other code is not cleared, and with the switch off no answer is handed over.
- NIT taken: this plan's opening line.
- NIT not taken: the gh stub does not run the jq filter (it fails toward running the suite); one long comment line.
- Found by my own mutants: the step asks the decider twice (once for the reuse, once for the matrix), so a check of
  what it was asked has to keep every ask. Ten mutants of the rule and its wiring, each red.
