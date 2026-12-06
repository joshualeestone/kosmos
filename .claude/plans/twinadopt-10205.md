# twinadopt-10205: the TWIN adopt arm waits for the read, not for 1.5 s (kosmos#10205)

## The card
`supervisor.retire-token-4530.test.js`'s "#4530 TWIN, adopt" arm went red on #10047's CI (run 47604541923, suite node
2/3, runner load 5.53 on 10 cores): "the adopted run's own token was not the one retired", one token left live. The
same file passed 3 of 3 alone on this Mac. #10047 changes only `ios/`, so the red was the test's.

## Cause
The arm starts a second supervisor, sleeps a fixed 1500 ms, then ends the session. The adopter reads the run's
instance with `list-sessions -F '#{session_name}	#{@kosmos_token_instance}'` (`bin/agent-supervisor.sh`, the adopt
branch; the only place the supervisor reads that format). On a loaded runner it can reach that read after the session is gone,
and then it has no run to adopt.

## Change (test only)
- The fixture's tmux shim touches `state/read-instance` when `list-sessions` is asked for the token instance, AFTER it
  has written both rows (the twin's, then this session's when alive). Only the adopt path asks that, so once the marker
  exists the adopter already has this session's row in its pipe, and ending the session cannot change what it reads.
  (Review 1: the first version touched it BEFORE the rows, leaving a gap between the touch and the alive check.)
- The TWIN arm asserts the marker is absent before the second supervisor starts (control), then waits for it with
  the fixture's `f.until` (the same 15 s budget every other wait in the file uses) and only then ends the session.

## Measured
- The gap itself, TWIN arm only, with a 0.4 s pause added in the shim just before the alive check (throwaway copies):
  - marker touched before the rows (the first version's order): fail 3 of 3;
  - marker touched after the rows (this version): pass 3 of 3.
- A wrapper that sleeps 2 s before running the real supervisor (`SUPERVISOR_UNDER_TEST`), TWIN arm only, each run
  under a 150 s limit:
  - main's version: no result within 150 s (the late adopter found no session, launched a run of its own and kept
    supervising it, so `f.ends(two)` never returned); never a pass;
  - this version: passes (1 of 1), before and after the review 1 change;
  - this version at normal speed: passes (1 of 1).
- The whole file at normal speed: 15 tests, 0 fail, 3 runs of 3.
On CI the same lateness gave the assertion instead of a hang (the adopter came late enough to miss the record but the
run still ended); both are the race this closes.

## Calls
- **A marker in the shim, not a longer sleep.** A longer sleep only moves the race (#4666 was this class on the UNTAGGED
  arm, closed by #4687 by waiting on an observable). Rejected: a supervisor log line to wait on, which would change the
  product for a test.
- **The ADOPT and UNTAGGED-adopt arms keep their 1.5 s sleeps.** They assert that no second run was launched; a late
  adopter does not make them red (it makes them check less), and the card is the red one. Noted, not changed.

## Weakest premise
That the marker is touched only by the adopt read. Measured by grep: `@kosmos_token_instance` appears in
`bin/agent-supervisor.sh` only in the launch path's `set-option` and the adopt path's `list-sessions`
(`engine/status.js` reads it too, but through the real tmux, never this fixture's shim). A future `list-sessions` read
of that format elsewhere would set the marker early; the control (absent before the second start) would catch one from
the first supervisor. That control cannot fail on today's code (the first supervisor launches and never makes this
read); it guards a future reader only.

## Tests
`supervisor.retire-token-4530.test.js` (this file) and `yarn test:pre-pr`.
