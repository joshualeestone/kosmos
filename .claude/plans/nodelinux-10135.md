# nodelinux-10135: run the node tests that need no Mac on hosted ubuntu, on pull requests

Card: kosmos#10135 (Baron Draxum's, taken by Mona Lisa). Also carries the fix for kosmos#10139 and the first fixes of kosmos#10142.

## What finished looks like
With the repo variable `KOSMOS_CI_NODE_SPLIT` set to `on`, a pull request runs every node test file not in `tools/node-macos-only.txt` on ubuntu-latest in three jobs and only the listed files on a Mac, in one job. A push to main and the release cut still run every node file on a Mac. The card closes on the measured queue on the two self-hosted Macs against 105, not on this merging (Baron's condition).

## Decisions
- **A list of the Mac-only files, not of the Linux-safe ones.** A new test file lands on ubuntu with no edit, and main's full Mac run catches one that should have been listed. Rejected: listing the safe files (2,579 lines, and every new file would start on the Macs).
- **A file is Mac-only when it fails on ubuntu or skips more tests there than on a Mac.** A red count alone would leave 50 files green on ubuntu that test nothing of what they exist for.
- **Behind a repo variable, off by default.** Merging changes nothing until Baron turns it on, and anything but exactly `on` is today's shape. The matrix comes from the scope job; if that job gave none, the suite takes the full Mac shape from a literal.
- **Main is never split.** Weakest premise (the card's own): a file green on ubuntu and unrun on a Mac at pull request time is caught only after the merge.
- **The required checks do not change:** the ruleset requires `test`, `windows` and `scope`, and the suite jobs feed `test`.

## Measured
- ubuntu, whole node suite with the per-file summary (run 47579636789): 22 files fail, 153 pass with something skipped.
- Those 175 on a Mac: 0 fail; 50 skip more on ubuntu, 103 the same.
- The list: 71 of 2,651 files (69 measured, and 2 read: a test that returns early off a Mac counts as passed).

## Not known
- The queue with the split on. That is the card's closing measure.
- Flaky files: one run on each side.
- Sharding: the list was measured with the whole node suite in one ubuntu job; the split runs it as three. Each test
  file is its own process either way, so only state left on disk between files could differ.

## Review round 1 (decisions)
- Main reuses a pull request's verdict (tools/ci-tree-reuse.sh). A split run is declined there, so main always has a
  full Mac run after a split pull request. Cost: with the split on, every merge runs main's suite (no reuse).
- tools/release.sh refuses KOSMOS_NODE_PLATFORM before the bump, as it does the sibling variables.
- linux.yml now runs in a cut's home, the arm the split runs.

## Review round 5 (decisions) and the measurement in the split's own arm
- Round 5 found nothing new. Not changed: sibling tests of run-tests.sh do not clear KOSMOS_NODE_PLATFORM from a
  developer's shell; they do not clear KOSMOS_NODE_SHARD either, and CI unsets both before any test runs.
- Run 47584938902 (ubuntu, a cut's home, the 71-file list's tree): 18 files failed, all listed; no unlisted file
  failed. Against the run with the home unset, one file's counts differed: server.inbox-clocktime-9601 skipped one
  test, which it does within 40 minutes of midnight on the runner's clock. The log has no "unbound variable" line
  (the sweep kosmos#10139 asked for, by running, not by reading 644 local declarations).

## Review round 4 (decisions)
- tools/test-ci-runner-route-5488.sh pinned the suite's runs-on line and read the matrix as a list: updated, with the
  split's runner cases evaluated. Every shell test that reads test.yml was run after it.
- Seven more files listed by reading: part of each runs only on a Mac. A third guard: an unlisted test file that asks
  whether it is on a Mac fails until it is listed or named as read (seven are named, each with why).
- The split's matrix is written only with exactly its seven rows.
- The list now: 78 files. 69 measured (11 need a Mac by nature, 2 wait on kosmos#10141, 5 on kosmos#10142, 51 skip
  more on ubuntu), and 9 read. The first run's 22 failing files are those 18 plus files fixed in this branch.
- Not changed: KOSMOS_NODE_PLATFORM is not checked against the host; a Mac share run on Linux by hand is a local
  mistake main's run does not depend on. startplugins' tempRoots override stays on both platforms.

## Review round 3 (decisions)
- The full Mac shape is never read from the generator in CI: scope writes a matrix only for a split run, so main's
  matrix is the literal in test.yml whatever tools/ci-suite-matrix.js prints.
- A second guard test: an unlisted file that skips a test off a Mac (the shapes the listed files use).
- Not changed: linux.yml no longer runs the plain arm on Linux. It runs by hand only, and the arm that decides the list
  is the one the split runs.

## Review round 2 (decisions)
- Not changed: --only with a shard and a platform. run-tests.sh refuses --only beside KOSMOS_TEST_PART, and a shard
  needs KOSMOS_TEST_PART=node, so the three cannot meet.
- Not changed: main never reusing a split run's verdict. Baron's condition on the card is that the full Mac run stays
  on main. The closing measure has to count main's own runs: they are what the split costs the two Macs.

## Steps
1. Per-file summary reporter and its wiring (done).
2. Platform share in tools/node-shard.js and run-tests.sh (done).
3. The matrix generator and test.yml (done).
4. The measured list (done), minus files fixed under kosmos#10142 as each is shown green on ubuntu.
5. Review loop, full validation, pull request.
