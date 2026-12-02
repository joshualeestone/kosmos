# mainreuse-9526: main's run reuses its PR's verdict when the tree is the same (kosmos#9526, option 2)

**Asked by Splinter (11-30 19:22):** what main-push node runs cost, and whether one can be skipped when the merged tree
equals a tree a PR run already passed; build it if safe.

**Measured 2026-11-30.** Main pushes: 17 node jobs, 377 of the day's 1,394 node minutes (27%). Of 45 recent merges, 14
(31%) landed exactly the tree their PR's run tested (the base from the run's log, merged with git and compared). So about
8% of node time. Dry run of the decider as it is now, on main's last 40 commits: 3 of
13 pull request heads would reuse (the first version, over an older window, 7 of 17; it is stricter now).

**Change.** On a push, test.yml's scope job runs tools/ci-tree-reuse.sh; a run id it prints skips the suite, as a
plans-only PR push already does (#5488), and `test` stays the one check. Any doubt runs the suite. One new read
permission for the scope job (pull-requests: read). Off switch: repo variable KOSMOS_CI_MAIN_REUSE=off.

**Why it is safe.** Equal trees include the workflow and every test. History is what they do not cover: a few tests read it,
and a change that adds an id of a commit only its branch had runs the suite. The branch gates ask more of the PR run. GitHub's merge and git merge-tree gave
the same tree for 10 of 10 open and recent PRs. A rerun of main always runs, and only a first-attempt green counts. The
source run must be at the PR's final head with its own suite jobs green, under six hours old. Windows, browser checks and
the release cut's own suite are separate and unchanged.

**Rejected.** A commit status or artifact naming the tested tree (a write permission, or a file PR code can write).
Comparing only commit times (it misses a merge between run and merge).

**Weakest premise.** Tests that read this repo's history can differ between a PR's merge commit and main's with the same
tree; only a commit id the change adds is caught. The base comes from the run's log line; a PR of this repo could print a false one, as it could edit
the workflow. And a second sample of the same files is lost, which is one way a flaky test shows.
