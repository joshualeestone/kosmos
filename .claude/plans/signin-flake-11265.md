# signin-flake-11265: make arm 3a3 of render-signin-again-11265.js deterministic (kosmos#11265)

## Finished looks like
Arm 3a3 of docs/browser-checks/render-signin-again-11265.js passes every run on an unchanged product, and still fails when the product claims "still waiting" on an error answer to Stop.

## Cause
The cancel stub set phase=idle as Stop landed. A poll could read idle and repaint the note before, or within a second after, the 500 answer's "could not confirm" line was read. Main failed 3 of 8 runs (12-18 comment on the card).

## Change (test only)
- A `pollsHeld` flag: while set, GET /api/connect answers 503, which acctFlowWatch treats as a missed poll (`if (!res.ok) return;`).
- Arm 3a3 sets it, waits 1.5 s so any poll answered before the hold is read, presses Stop, reads the line, then releases the polls and checks ended / empty field / Stopped as before.

## Rejected
- Longer timeouts or retries: still a race.
- Changing web/index.html to keep the line longer: changes shipped behaviour for a test.

## Measured
10 of 10 runs clean on the branch (57 passes each); control (product says "still waiting" on an error answer) fails the three 3a3 assertions.
