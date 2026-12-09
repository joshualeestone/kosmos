# wintcs-10594: the four teamCanStart arms run on Windows (kosmos#10594)

## Problem
engine/create.teamcanstart-10588.test.js (from #10593) skipped four arms on Windows: the real create they compare with
asks status.paneRoster who is running, and that listing here is test-support/fake-tmux.sh, which Windows cannot run by
its shebang, so the create refused early ("we could not check which agents are already running").

## Change
On win32 only, status.setPaneSource(() => ''): the same empty roster fake-tmux answers on Mac and Linux with no panes
file. The job already goes to jobfixture's stand-in Task Scheduler (useJobStore). The four skipOnWin32 skips go.

## Rejected
Driving the roster from Windows' job store, as the card guessed: paneRoster reads panes, not jobs, and
engine/create.apostrophe-8784.test.js uses this same seam on Windows.

## Verification
macOS 10/10 none skipped; windows-tests-1777 31/31. The PR's Windows job runs the four arms (stacked PR on #10593;
windows.yml runs on every pull request).
