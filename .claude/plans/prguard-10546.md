# prguard-10546: the local gate runs the test that judges the shell test list

Task 40 of Fleet Builders, from pull request #10546 (card #10534).

## What happened

#10546 added an entry to package.json's `test:shell` list that was not a plain script call. Seven review rounds
and `tools/pre-pr.sh` passed. The first CI run went red on Linux and Windows in `tools.shell-shard-4317.test.js`.
pre-pr runs the tests of the files a branch changes plus the repo-sweep tests listed in `tools/pre-pr-guards.txt`,
and that test was not listed. The list's own header says: a repo-sweep test that reddened a PR and is not here, add it.

## The change

One line in `tools/pre-pr-guards.txt`: `tools.shell-shard-4317.test.js`, the test that went red. It reads the real
`test:shell` list and `tools/shell-macos-only.txt`. It takes about 10 seconds here.

## Rejected

- `tools.no-mac-shell-9889.test.js`: I listed it first, saying it judges the same list. Review round 1 read it: it
  tests the decider that skips the macOS shell job, against fixture repositories, and never reads the real list. It
  is not a repo sweep, so it does not belong here.
- The other tests that read `test:shell` (`install.reachable-1662`, `install.local-board`): they read it for another
  purpose. Not shown to have reddened a pull request, and not run for this change.
- Making pre-pr derive guards from what a test reads: a larger change; the list is the stated mechanism.

## Weakest premise

That a hand-kept list keeps up. It did not here, and the next sweep test added without a line has the same gap.

## Proof

`node tools/pre-pr-tests.js` now names the file (1; 0 on main). `tools.pre-pr-9486.test.js` passes 22 of 22.
That the first test can fail is shown by #10546's first run.
