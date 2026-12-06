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
`engine/tmuxsignin.js` (shared by both sign-ins, convention 5) gains:
- `endSession(owner, socketName, session, folder)`: reads the pane's process (`list-panes -F '#{pane_pid}'`), kills
  the session, then ends that process and every process under it: TERM now, KILL after a short wait for any still
  there with the same start time. It then forgets the record. Used by both `end()`s and by both `start()`s'
  clear-the-socket step.
- `recordPane(owner, socketName, session, folder)`: after `new-session`, writes the pane's pid and its start time
  (`ps -o lstart=`) to `<sign-in folder>/signin-process.json`.
- `endLeftover(owner, folder)`: ends the recorded process if it is still the same one (same pid AND start time, so a
  reused pid is never touched), then removes the record.
- `agysignin.endLeftover()` and `musesignin.endLeftover()`. `start()` calls them, and so does the board at start-up,
  after live execution is on (`server.js`, beside `worldstarts.drainAtBoot()`).

Every signal and `ps` goes through the live-execution gate. Not on Windows: the tmux sign-ins do not run there.

## Calls
- **End by pid, not by name.** The card forbids pkill, and a name could match the person's own agy. Only the pane's
  own process and its descendants are signalled.
- **A start time with the pid.** A record read after a board restart can name a pid the system has reused. lstart is
  per second; a different process on the same pid in the same second is the residual.
- **TERM, then KILL.** TERM ended the real agy (measured). KILL is for a program that ignores TERM, and is sent only to
  a pid whose start time is still the recorded one.
- **Descendants listed before any signal.** Once the parent dies its children are reparented to launchd and no longer
  look like its children.

## Weakest premise
That the pane's process tree is the whole of what a sign-in started. A program that double-forks out of its tree
(a daemon) is not found by ppid. agy's own background process on a networked start (#10227) was not running under
91214 when it was read (no children), so it was not measured.

## Tests
`engine/signinend-10229.test.js`, through a real tmux on a private socket: a stand-in that ignores SIGHUP (and one that
also ignores TERM) outlives its pane on today's code, and is gone after each of these: agy end (Stop, give-up, the next
start), Muse end, a leftover from an earlier board (`endLeftover`), and a reused pid is left alone.
