# signinend-10229: a hidden sign-in that ends also ends the program it started (kosmos#10229)

## The card
An agy sign-in helper the board started on 12-03 at 14:26:13Z (pid 91214) was still running three days later,
reparented to launchd, holding its pty and calling Google every 6 minutes. Its tmux server was gone.

## What the live sample showed (read before it was ended; on the card, issuecomment-7461128278)
- The board log has "agy sign-in: ended stopped at step none" at 14:26:13.270Z, 74 ms before agy's own first log line,
  and no sign-in line after it. So this sign-in WAS ended (a Stop or a second Sign in within about 100 ms of its start):
  `end()` cleared the timer and ran `tmux kill-session`. The server exited and closed the pty, and agy kept running.
  No timer was left to look again.
- `kill -TERM 91214` ended it within a second.

## Cause
Ending a hidden sign-in kills its tmux session and nothing else. Whether the program in the pane exits then is up to
the program: agy did not. Muse is the same (`engine/musesignin.js`): its pane is `/bin/sh -c '... muse login; ...;
exec sleep 3600'`. Both `start()`s also kill any session left on the socket the same way, so a leftover's program
survives that too. After a board restart, nothing knows the program exists at all.

## Change
`engine/tmuxsignin.js` (shared by both sign-ins, convention 5) gains, each taking the sign-in's own `tmux` function (so
a test that stands tmux in never reaches a real process):
- `endSession(owner, tmux, session, folder)`: reads the pane's process (`list-panes -F '#{pane_pid}'`) and, BEFORE the
  session is killed, that process's tree with each member's start time (a shell in the pane dies with the session, and
  its child then belongs to launchd: measured on Muse's `sh -c ... muse login`). Then kills the session, sends TERM to
  the tree, and KILL after a short wait to any member still there with the same start time. Then `endLeftover`.
  Used by both `end()`s and by both `start()`s' clear-the-socket step.
- `recordPane(owner, tmux, session, folder)`: after `new-session`, writes the pane's pid and start time, and the
  board's own pid and start time, to `<sign-in folder>/signin-process.json` (flushed temp-then-rename, #8718).
- `endLeftover(owner, folder, { except, replacing })`: ends the recorded process if it is still the same one (same pid
  AND start time), then removes the record. A record whose board is still running is that board's live sign-in
  (several boards can share one data folder): only a new Sign in (`replacing`) ends it; the start-up sweep and an
  `end()` leave it (reviews 1 and 6).
  A record kept because its process could not be checked is never overwritten by the next sign-in's `recordPane`,
  and every kept record or failed `ps` writes one line to the board's log (review 7).
  When `ps` cannot run (a timeout, the gate closed), the record is KEPT for the next start or start-up (review 2):
  "ps failed" is not "the process is gone", and dropping the record there would make the leftover unfindable.
  A tree is the pane process's descendants plus its process group (review 3): tmux starts each pane in a new session,
  so the pane process leads a group that keeps what it runs. After Muse's pane shell has died with its tmux server,
  `muse login` is no longer its child but is still in its group. A group number is not given to a new process while
  the group has members. With the pane's process gone, its number may since have led an unrelated group (review 5),
  so only members started within 10 seconds after the recorded pane count; muse login starts within milliseconds.
- `agysignin.endLeftover()` and `musesignin.endLeftover()`, called by the board at start-up after live
  execution is on (`server.js`, beside `worldstarts.drainAtBoot()`).

One `ps -A -o pid= -o ppid= -o pgid= -o lstart=` gives the tree and every start time (review 1: one call per process ran on the
board's event loop), in `TZ=UTC LC_ALL=C` so a board started by launchd and one started from a shell read the same
start time for the same process. Every `ps` and signal goes through the live-execution gate. Not on Windows: the tmux
sign-ins do not run there.

## Calls
- **End by pid, not by name.** The card forbids pkill, and a name could match the person's own agy. Only the pane's
  own process and its descendants are signalled.
- **A start time with the pid.** A record read after a board restart can name a pid the system has reused. Start
  times within 2 seconds count as the same (lstart is per second, and Linux derives it from a boot time that can move
  by a second; review 6); a different process on the same pid within those 2 seconds is the residual.
- **TERM, then KILL.** TERM ended the real agy (measured). KILL is for a program that ignores TERM, and is sent only to
  a pid whose start time is still the recorded one.
- **The whole tree, not only the pane's process** (review 1 warned the other way). Muse's pane is a shell, so the
  program IS a descendant. Known risk, kept: a child the program starts on purpose to outlive the sign-in (a browser
  on Linux started through xdg-open, a shared daemon) is ended too. On a Mac `open` hands a browser to launchd, so it
  is not a descendant; agy 91214 had no children at all when read.
  This applies on success too: a done sign-in ends its tree, so such a browser would close right after the sign-in.
- **Overlapping boards, a residual kept** (review 3): a board that boots while the previous board is still shutting
  down leaves that board's live sign-in alone, and nothing ends a sign-in when a board exits. Its program is then ended
  at the next Sign in or the next start-up, not at once. Ending another board's live sign-in is the worse error.
  A new Sign in replaces another board's running sign-in, as the session kill already did on the one socket a macOS
  account's boards share.

## Weakest premise
That the pane's process tree is the whole of what a sign-in started. A program that double-forks out of its tree
(a daemon) is not found by ppid. agy's own background process on a networked start (#10227) was not running under
91214 when it was read (no children), so it was not measured.

## Tests
`engine/signinend-10229.test.js`, 13 tests, through a real tmux on private sockets. A stand-in that ignores SIGHUP
(and one that also ignores TERM) outlives its pane, as the CONTROL arm shows, and is gone after each of these: agy
Stop, give-up and the next Sign in, Muse Stop (Mac only, as the Muse flag is), and a leftover after a board restart.

Measured against main's agysignin.js and musesignin.js:
- 6 arms fail: agy Stop, give-up, next Sign in, TERM-ignoring, restart, Muse Stop.
- 7 pass: the CONTROL, and six arms that call the helper directly (a reused pid, two boards, ps failing, a program
  found by its process group after its pane shell died, a reused group number, a kept record not overwritten).
Each of those six fails with its own guard turned off: the running-board check (and the replacing rule), the
keep-the-record check, the group match, the 10-second window, and the no-overwrite check (the reused-pid arm has a
positive arm on the same instrument).

The test only signals a process it started, and only while that process still has the start time it had then.

## Known residuals
- A host whose `ps` cannot print `pgid` or `lstart` (BusyBox) logs "could not read the process table" on each end and
  start, and ends nothing beyond the session, as before this change. The record is kept.
- A sign-in whose record could not be written (an earlier record kept, or the board's own start time unread) is
  ended through its pane while this board runs, but not found after this board dies.
