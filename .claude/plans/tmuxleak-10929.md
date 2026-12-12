# tmuxleak-10929: the #10841 uninstall test leaves a private tmux server running when it is hard-killed

Card: kosmos#10929 (claimed:raiden). Test-only.

## Finished means

A SIGKILL of `install.uninstall-stopagents-10841.test.js` at any point leaves no tmux server behind, measured as the
count of tmux servers (parent 1, command a tmux binary) before and after; and the whole file is still green (22 tests before, 23 with THE HOLD PIN).

## Cause

Every fixture session ran `exec cat`, which never exits, and the file ends each server in `t.after`
(`killServerAt`). A SIGKILL skips `t.after`, so the server stayed up with nothing to end it. `tools/run-tests.sh`
KILLs a file that outlives its TERM; this file did not stop on a TERM in the measurement below.

## Change

`install.uninstall-stopagents-10841.test.js`:
- `TEST_ALIVE` (`kill -0 <this test process>`) and `HOLD` (`while TEST_ALIVE; do sleep 1; done`).
- All five `exec cat` keep-alives become `HOLD`: the session exits within a second of the test process, its
  session closes, and tmux exits with its last session (`exit-empty`, on under `-f /dev/null`).
- The two loops that wait for a session's mark before the uninstall starts (`inside`, `me`) exit when the test
  process is gone, so a kill there does not leave a session looping (or run an uninstall after the test).
- Every fixture session starts `/bin/sh -c ...`, never the person's own `$SHELL` (`HOLD` is POSIX shell; a fish or csh
  `$SHELL` could not parse it). Challenge-loop review 1.
- THE HOLD PIN (new test, source text): no `exec cat` in the file, at least 5 `new-session` calls found (control), and
  each starts `/bin/sh -c` with `HOLD` or `TEST_ALIVE`. Three mutated copies (a cat put back, the shell dropped, the
  hold replaced by a plain cat) each fail with their own message; the real file passes. Challenge-loop review 1.
  Review 2: quotes of any kind count as a new-session, a call with no `.status` before the next one fails rather than
  being read past, and a cat, a sleep of 100 s or more, or a tail -f in a session command fails. The pin checks text,
  not the kill itself; its name and comment say so.
  Review 3: the `inside` and `me` sessions run `${cmd}`, defined on a line above the call, so the pin now reads that
  `const cmd =` line, requires it to end on `${HOLD}`, and checks it for a never-ending command. Every site must reach
  HOLD itself (TEST_ALIVE in a wait loop no longer satisfies it). Controls: either cmd ending on `tail -f` or a long
  sleep fails.
  Review 4: the `const cmd =` line must sit in the same test as the call (after the nearest `test(` above it).
  Control: with the `me` test's line renamed, the pin fails; before this change it read the `inside` test's line and
  passed.

Rejected: one detached watcher per server that runs `tmux -S <sock> kill-server` when the test dies. It covers every
session in one place, but `engine/tmux-kill-socket-6857.test.js` refuses an `-S` kill-server anywhere but
`killServerAt`, and that rule exists for good reason (#6851). Ending the sessions needs no kill-server at all.

Not covered: a kill that lands while a pane's own uninstall runs lets that uninstall finish against the private
sandbox first, then the pane ends. The test pid could be reused by another process within the one-second check, which
would keep the sessions up until that process ends; the window is that one second. A hard kill still leaves the
`kts-` temp folder (tmpscope documents it) and the stand-in server case's `/tmp/us-*` folder; both are folders, not
running processes.

## Measured (Mortals, 12-12, main 3dd3652b6e)

| Run | Before fix | After fix |
|---|---|---|
| Whole file | 10 -> 10, 22/22 (before the pin) | 10 -> 10, 22/22 (before the pin) |
| KILL test-file process, server up | 10 -> 11 | 10 -> 10 (twice) |
| KILL node --test and file, server up | 11 -> 12 | 10 -> 10 (twice) |
| TERM to the test-file process | did not stop the file | (unchanged) |
| After review 1 (`/bin/sh`, pin): KILL with a server up | | 10 -> 10; whole file 23/23 |

Guards: `engine/tmux-kill-socket-6857.test.js` and `tools.node-platform-10135.test.js` 12/12.
