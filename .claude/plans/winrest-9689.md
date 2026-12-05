# kosmos#9689: the Windows nightly's red files (seven test files, no product code)

## What finished looks like
- The nightly of the unselected test files is green on this branch on a hosted Windows machine.
- Every edited file that the regular Windows job now selects is green in this pull request's Windows check.
- No edit weakens a test on macOS or Linux.

## The files and why each was red on Windows
| file | cause (a test fault each time) | where it runs on Windows now |
|---|---|---|
| engine/stopfollow-9737 | a pipe name Windows refuses as not Kosmos's own shape | nightly: measured green |
| engine/update-pause-6620 | an install root that can be created on Windows (red since kosmos#9915) | nightly: measured green |
| tools.whats-new-pool-shipped-9829 | a /bin/sh git spy on PATH | nightly: measured green |
| engine/musefront.failing-9817 | asserts a POSIX file mode | pull request job: not yet measured |
| server.avatar-cache-9004 | no fake tmux stand-in on Windows | pull request job: not yet measured |
| server.room-connections-9837 | forward-slash fixture keys; a tmux-only read | pull request job: not yet measured in final form |
| test-support.failing-files-reporter-9703 | the reporter named by a drive path, read as a URL | pull request job: not yet measured |

Four files moved from the nightly to the pull request job because their text now mentions Windows (speaksWindows in
tools/windows-tests.js). That is the rule working, and it means the nightly's green does not cover them.

## Measured
- Hand-started nightly on e4bec7f078: run 47444709233, 10 shards, 168 files each, 0 red.
- On a Mac: each edited file run singly, 0 fails; the three tree guards and engine/windows-tests-1777.test.js, 0 fails.

## Review 1 (blind, whole branch)
- No blocker. Selection confirmed with the repo's own selectTree on main and on the branch.
- [WARNING] the in-process git recorder sees only execFileSync: said in the test's comment.
- [NIT] update-pause's new root takes update.js's not-ENOENT arm on a Mac: harmless. [NIT] the reporter's skipped test
  would probably pass on Windows: left skipped, since nothing on Windows asks for the report.

## Not known
- Whether the four unmeasured files are green on Windows: the pull request's Windows check says. Least certain: the
  reporter test's forced-kill case.
