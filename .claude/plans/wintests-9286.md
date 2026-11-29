# kosmos#9286: the files #8378 made pass on Windows join the Windows CI job

## Finished looks like
Every test file that speaks about Windows (a win32 host branch, or one of the Windows fixtures #8378 built) runs in
the Windows CI job unless HOST_BRANCH_EXCLUDED says why it cannot run there; the job fits its time with room; and a
test fails on the Mac if a file is left out.

## Calls
- **Selected by content, not by listing.** tools/windows-tests.js selects a file whose text branches on a win32 host
  (the existing HOST_BRANCH rule) or requires test-support/faketmux-win, jobfixture, runnerstub or
  tmpscope-outside-home (WINDOWS_FIXTURE). Before, such a file only had to be LISTED somewhere, and the exclusion list
  was where about 370 of them went. Now leaving one out takes an exclusion entry.
- **An exclusion is for a file that cannot run there.** A file whose every test skips there is selected and named in
  ALL_SKIP_OK, so the runner says (stale) when one of its arms starts to run. Only files that fail or hang there stay
  excluded, each with its reason.
- **Four shards, one job each** (WINDOWS_TESTS_SHARD=k/4, matrix in windows.yml, fail-fast off). One job had reached 29
  of its 33 start minutes with 373 files. Round robin over the sorted list; KNOWN_RED, ALL_SKIP_OK and FLAKY are cut to
  the shard's own files so another shard's entry is not "not run" here.
- Files fixed with no Windows signal left (cli.version-4892, the feedback-note files) are named in ALSO / ALSO_ROOT.
  In all 23 ALSO / ALSO_ROOT entries have no signal and run only by their line; a test pins them.

## Rejected
- A second job for the new files only: two hand-kept selections, and the first job is already near its budget.
- "The inventory on Homer's box is the guard": it runs by hand, so a change between inventories is unseen.
- Listing every file in ALSO by hand: the same gap the card describes, one forgotten line at a time.

## Weakest premise
That one green probe run means stable greens: each file ran once on the runner (run 46194298475). Timing-sensitive
files may flake; FLAKY or KNOWN_RED is where they go when they do. engine/windows-tests-1777.test.js joins by its own
fixtures; probe 3 (run 46197721943) ran it there: 25 of 26 pass, and the one red is the workflow test reading the
probe branch's own edited trigger (`branches: ["main", "wintests-9286-never-merge"]`), which the real workflow does
not have. This PR's run is the first with the real workflow.

## The required check
The "CI must be green" rule (kosmos#6328) requires a check named exactly `windows` (read from the ruleset,
2026-11-28). The shard jobs are "windows shard k", and a last job with id `windows` (no name of its own, needs the
shards, if always()) is green only when every shard is. Without always() a failed shard skips it, and a skipped
required check counts as passed.

## Measured
Probe run 46194298475 (branch wintests-9286-never-merge, six shards, every candidate selected): of 456 candidate
files (371 excluded, 82 with a Windows fixture in no list, 3 by hand), 366 pass, 85 skip every test, 5 have reds
(10 tests, filed as kosmos#9343 and listed in KNOWN_RED). The 373 already selected all passed. 49 minutes of file time
in all; 7 to 14 minutes per shard job. Not measured by any probe: 11 files main selected by name after the probe's
base (#9336's ALSO additions); main's own Windows job runs them. Four-shard timing is measured first by this PR's run.

Probe 2, run 46197221166, after rebasing onto #9336 (which added seven exclusions and fixed the projects.test.js and
reporthook.test.js reds): of the seven, six run and pass, tools.pinned-keys-read skips every test (ALL_SKIP_OK); the
projects and reporthook KNOWN_RED entries pass now and are dropped. kosmos#9343 keeps 3 files, 3 tests.

Probe 4, run 46201262704, after rebasing onto #9342 (Angel's #9262 slices): its ten changed files all pass.
server.remove-2264, server.sourcechannel-2066 and server.sourcechannel-promote-2934 run their arms now and leave
ALL_SKIP_OK; accountcarry-8048 is fixed (#9273) and leaves KNOWN_RED. kosmos#9343 keeps 2 files, 2 tests.

After the 0.8.33 hold lifted, main gained #9353 (#9284: the register routes run on Windows) and ftw-9262c; rebased
again, and server.register-routes-6714 left ALL_SKIP_OK (#9353 measured its arms green there).

## Result
HOST_BRANCH_EXCLUDED is empty (an entry now needs a card); ALL_SKIP_OK holds 86 (the 4 it had, 85 from probe 1, tools.pinned-keys-read from probe 2, less 3 after probe 4 and register-routes after #9353); KNOWN_RED 2 files (#9343); ALSO and
ALSO_ROOT carry the files with no signal (23, three of them added here). 848 files selected after the rebase (830 before it) (windows-tests-1777.test.js joins, since its
fixtures carry the branch text; it is plain logic).

## Decided, not missed
- A new file whose every test skips on Windows is caught on the Windows runner only (a red naming the file and
  ALL_SKIP_OK). A Mac-side guess by counting test( against skipOnWin32( calls was measured against the probe: it found
  11 of the 85 real skip-everything files and wrongly flagged one file that runs, because most files share one skip
  value across many tests. Not built.
- The shard count is written twice in windows.yml (the matrix and the `/4`); the 1777 test fails when they disagree.
  Deriving it from strategy.job-total was considered and not done: the pin already catches a mismatch.
