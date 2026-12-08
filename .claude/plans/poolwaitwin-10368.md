# poolwaitwin-10368: skip the two release-cut detection tests on Windows (kosmos#9689, from #10368)

## Why
The scheduled windows-rest run (48036809143, main 34eadd9ef3) failed twice in `tools.pool-wait-10368.test.js`:
the two tests that expect a suite started under `tools/release.sh`, or with a live `KOSMOS_RELEASE_CUT_PID`,
to count as a release cut. On Windows the pool check refuses them instead (rc 1 where 0 is expected). Reported by
Mona Lisa on #10368 and #9689.

## Call
Skip those two tests on win32 with the repo's `skipOnWin32` helper (test-support/skip-on-win32.js), its reason naming
the mechanism: `ps -o command=` / `ps -o ppid=` and `kill -0` on a node pid (pool-wait.sh), which Git Bash does not
answer the same way. Read from the code, not measured on Windows. A release cut runs `tools/release.sh` in bash on a Mac
(through its signing and notarize libs, tools/lib/cut-sign-preflight.sh and notarize-binaries.sh; windows-tests.js already says "tools/release.sh, bash on a Mac" for #10086), and
both tests read POSIX process ancestry and pids, which Git Bash on Windows does not give the same way. No code
change: the rule they test is a rule about a cut, and Windows never runs one.

## Side effect, decided: the file joins the per-PR Windows job
Calling `skipOnWin32(` makes tools/windows-tests.js (`speaksWindows`, HOST_BRANCH) select the file
into the Windows job every pull request runs, and windows-rest drops selected files, so the nightly run no longer
runs it. Kept: that is the repo's rule for a file that knows about Windows, and its other 11 tests passed on
Windows in the failing nightly run. Cost: a Windows red in those 11 now fails every PR (no nightly retry), and
the file has no entry in tools/windows-test-times.json until the table is next rebuilt (no meta test needs one).
Rejected: wording the skip so the selector misses it, which would keep the file nightly by hiding what it knows.

## Rejected
- Making the ancestor walk and pid check work under MSYS: work for a case that cannot happen (no cut on Windows).
- Skipping the whole file: the other 11 tests (pool marker, controls, run-tests blocks) passed on Windows and
  still guard there.

## Tests
- On this Mac, through queued-heavy: 13 of 13 pass, 0 skipped, so the Mac arms still run.
- 2 of 13 skip on win32, so ALL_SKIP_OK in tools/windows-tests.js is not needed.

## Weakest premise
The skipped arms would also miss a real Windows gap in `_kosmos_pool_wait_cut_holds`: on a Windows computer under a
live pool marker, a suite would be refused even if it were a cut. Accepted: a cut never runs on Windows, and the
marker is written only by the Mac's merge-pool tooling.
Not measured on Windows: that the two skips are the whole failure there. This PR's own `windows` job is the check
(the nightly run no longer runs this file). #9689 also names server.macinuse-9827, not touched here.
