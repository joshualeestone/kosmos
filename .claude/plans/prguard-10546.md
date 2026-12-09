# prguard-10546: the local gate runs the two tests that judge the shell test list

Task 40 of Fleet Builders, from pull request #10546 (card #10534).

## What happened

#10546 added an entry to package.json's `test:shell` list that was not a plain script call. Seven review rounds
and `tools/pre-pr.sh` passed. The first CI run went red on Linux and Windows in `tools.shell-shard-4317.test.js`.
pre-pr runs the tests of the files a branch changes plus the repo-sweep tests listed in `tools/pre-pr-guards.txt`,
and that test was not listed. The list's own header says: a repo-sweep test that reddened a PR and is not here, add it.

## The change

Two lines in `tools/pre-pr-guards.txt`: `tools.shell-shard-4317.test.js` (the one that went red) and
`tools.no-mac-shell-9889.test.js` (its sibling: it also judges the `test:shell` list against
`tools/shell-macos-only.txt`). Together they take 8 seconds here.

## Rejected

- Listing every test that reads `test:shell` (`install.reachable-1662`, `install.local-board`): they read the list
  for another purpose and did not redden. The header's rule is about tests that did.
- Making pre-pr derive guards from what a test reads: a larger change; the list is the stated mechanism.

## Weakest premise

That a hand-kept list keeps up. It did not here, and the next sweep test added without a line has the same gap.

## Proof

`node tools/pre-pr-tests.js` now names both files (2; 0 on main). `tools.pre-pr-9486.test.js` passes 22 of 22.
That the first test can fail is shown by #10546's first run.
