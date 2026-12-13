# modeflake-11013: the #8988 MODE test's control pane races a timer (kosmos#11013)

## Measured, on this Mac with the test's private tmux socket

The CONTROL arm made a pane running `/bin/sleep 0.3; exit 1`, then made three tmux calls: read its id, set
remain-on-exit, and set the failing hook. On a slow runner, 0.3 s can run out before those land. That fails two ways,
and each reproduces with the exact CI message:

- **The pane dies before its id is read.** `cp` is `''`. The wait for the control pane to die can then never pass:
  `includes('' + ' 1')` finds no dead pane, and every string includes `''`, so "gone" is never true. Reproduced 3 of 3
  by making the sleep 0: "timed out waiting for the control pane to die", as on PR #11006 (job 151205130997, 45.6 s).
- **The pane dies after the id is read but before the hook is set.** No error is queued, and the CONTROL reads `'0'`.
  Reproduced 3 of 3 by a 500 ms pause after the id was read: "CONTROL: the arm can see a failing hook command, actual
  '0'", the message PR #11002 failed with. That shows this race CAN give #11002's red, not that it did: the same
  message would also come from the 800 ms wait below. Only #11006's message is unique to this race.

## The change

The control pane runs `/bin/sh -c 'read -r _; exit 1'` (sh, not whatever shell tmux defaults to) and is told to exit (send-keys Enter) only after remain-on-exit and the hook
are set. Each of those calls now asserts its exit status, and the pane id must look like `%N`. So an empty id fails at
once with its own message, not after a 20 s wait.

Controls, after the change:
- The 500 ms pause after the id, plus a 2 s pause before Enter: passes, 2 of 2.
- The hook without its failing command: the CONTROL goes red ('0'), so the arm can still see a failing hook.
- The whole file passes: 14 tests, 14 pass, 0 fail (run after the attach-wait change).

## Not changed, and why

- **The 800 ms wait after a client attaches stays for the arms that expect NO mode** (MODE's keep, RACE). An absence
  has no signal to wait on, and a slow error display there could only turn a real red green, never cause a false red.
  For the CONTROL, which expects a mode, the read now polls up to 10 s for it (`modeOfAttached(f, 'control', true)`).
  That was the other candidate cause of #11002's '0', so both candidates are now bounded on a signal.
- **STARTUP and ADOPT have the same shape.** STARTUP plants a pane running `sleep 0.4; exit 9` and sets remain-on-exit
  after it, unchecked. If 0.4 s runs out first, the session ends with nothing kept and the wait for the planted pane
  to die times out. ADOPT gives its pane a 1.5 s node timer that must outlive the supervisor's adoption. Neither has
  failed on CI that I found. They are outside this card's test, so they are named here, not changed: a red in either
  is this same race, not a new bug.

The card's ask 2 (a red of only this test on an unrelated PR gets a fresh run) is a rule for people, not code. It stays
on the card.

## Tests

`node --test supervisor.macrestart-8988.test.js` locally (macOS, real tmux, private socket). CI's `suite (node macOS)`
runs it.
