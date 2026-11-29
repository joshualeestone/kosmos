# kosmos#9284: the register route tests run on Windows

## Goal
server.register-routes-6714.test.js skipped its three arms on Windows. On Windows the register survey reads Task Scheduler, which a test process never reaches, so the agent the test made was offered no notice and every call answered 400.

## Change
- At the top of the file, call test-support/jobfixture.js's `useJobStore()`. On Windows it installs the stand-in Task Scheduler (the win32job runner seam), so the survey's list and the register's /Create and /Run reach the sandbox. On macOS and Linux it does nothing.
- Drop the three skipOnWin32 skips and the now-unused import.
- tools/windows-tests.js: move the file from HOST_BRANCH_EXCLUDED into ALSO_ROOT, so the Windows job runs it.

## Rejected
- Passing `platform: 'win32'` to survey() per arm. The routes call survey() with no options, so that arm would test the engine and not the HTTP route.

## Measured
- windows-latest run 46202663750: pass=3 fail=0 skip=0.
- Control run 46202688372, the same tree without useJobStore(): pass=0 fail=3, `400 == 200`.

## Weakest premise
The stand-in answers the Kosmos-folder CSV list the way real schtasks does with no Kosmos tasks. The stand-in's own tests cover that shape; this card does not re-prove it.
