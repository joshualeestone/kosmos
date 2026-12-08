# poolwaitwin-10368: skip the two release-cut detection tests on Windows (kosmos#9689, from #10368)

## Why
The scheduled windows-rest run (48036809143, main 34eadd9ef3) failed twice in `tools.pool-wait-10368.test.js`:
the two tests that expect a suite started under `tools/release.sh`, or with a live `KOSMOS_RELEASE_CUT_PID`,
to count as a release cut. On Windows the pool check refuses them instead (rc 1 where 0 is expected). Reported by
Mona Lisa on #10368 and #9689.

## Call
Skip those two tests on win32, with the reason in the skip. A release cut runs `tools/release.sh` in bash on a Mac
(codesign and notarytool steps; windows-tests.js already says "tools/release.sh, bash on a Mac" for #10086), and
both tests read POSIX process ancestry and pids, which Git Bash on Windows does not give the same way. No code
change: the rule they test is a rule about a cut, and Windows never runs one.

## Rejected
- Making the ancestor walk and pid check work under MSYS: work for a case that cannot happen (no cut on Windows).
- Skipping the whole file: the other 11 tests (pool marker, controls, run-tests blocks) passed on Windows and
  still guard there.

## Tests
- On this Mac, through queued-heavy: 13 of 13 pass, 0 skipped, so the Mac arms still run.
- 2 of 13 skip on win32, so ALL_SKIP_OK in tools/windows-tests.js is not needed.

## Weakest premise
Not measured on Windows: that the two skips are the whole failure there. The next scheduled windows-rest run is the
check; #9689 stays open until it is green (it also names server.macinuse-9827, not touched here).
