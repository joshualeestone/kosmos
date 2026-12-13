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
  '0'", as on PR #11002.

## The change

The control pane runs `read -r _; exit 1` and is told to exit (send-keys Enter) only after remain-on-exit and the hook
are set. Each of those calls now asserts its exit status, and the pane id must look like `%N`. So an empty id fails at
once with its own message, not after a 20 s wait.

Controls, after the change:
- The 500 ms pause after the id, plus a 2 s pause before Enter: passes, 2 of 2.
- The hook without its failing command: the CONTROL goes red ('0'), so the arm can still see a failing hook.
- The whole file passes (counts in the PR).

## Not changed, and why

The 800 ms wait after a client attaches, before reading the mode (in modeOfAttached), is still a timer. Neither CI red
came from it. Both are explained by the race above and reproduce from it. Reasoned, not measured: an error display
slower than 800 ms would make the CONTROL read '0' on a slow runner. If that red appears after this change, that wait is
the next one to bound.

The card's ask 2 (a red of only this test on an unrelated PR gets a fresh run) is a rule for people, not code. It stays
on the card.

## Tests

`node --test supervisor.macrestart-8988.test.js` locally (macOS, real tmux, private socket). CI's `suite (node macOS)`
runs it.
