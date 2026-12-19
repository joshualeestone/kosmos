# signin-flake-11265: make arm 3a3 of render-signin-again-11265.js deterministic (kosmos#11265)

## Finished looks like
Arm 3a3 of docs/browser-checks/render-signin-again-11265.js passes every run on an unchanged product, and still fails when the product claims "still waiting" on an error answer to Stop.

## Cause
The cancel stub set phase=idle as Stop landed. A poll could read idle and repaint the note before, or within a second after, the 500 answer's "could not confirm" line was read. Main failed 3 of 8 runs (12-18 comment on the card).

## Second cause, found in review (a product race)
The 12-18 failures were of two kinds: a note reading "Stopped" (the idle poll above), and an EMPTY note. The empty one was the page: a poll answered with the live code step before Stop, read after the error answer, cleared the could-not-confirm line (the live-phase branch of acctFlowPaint), and the ended poll after it then had no line to turn into Stopped. acctFlowWatch had no guard against stale answers; first run's frConnWatch has FR_CONN_SEQ.

Fix: ACCT_FLOW_SEQ. The Stop handler bumps it before sending and again after the answer; acctFlowWatch drops an answer whose sequence changed while it was in flight AND which shows the sign-in still running (frConnActive). Only live-step answers are dropped: a sign-in that finished as Stop was pressed answers connected, and a blanket drop would have told the person "Stopped" for a sign-in that connected (review iteration 3). Stale idle (ended) answers still paint. After an accepted or unconfirmed Stop that is right. After a Stop REFUSED because another Kosmos window owns a live sign-in, a pre-Stop idle answer can hide the panel and stop the poll while that sign-in runs (review iteration 8). Main has the same hole (it paints every answer); it is recorded with the start-time twin on kosmos#11529, not fixed here.

Not done here (kosmos#11529): first run's FR_CONN_SEQ also bumps on start and on every poll. acctAddStart does not, so a slow idle poll from an earlier flow could still land after a new start. That hole predates this branch; it is not this card's defect.

New arm 3a5 holds a pre-Stop poll, answers the Stop first, then releases the held poll as connected, and expects Connected.

New arm 3a4 forces the stale order every run: it holds one pre-Stop poll (which read the live step), presses Stop with an error answer, releases the held poll, and expects the line kept and then Stopped. On main's page it fails both of those every time with an empty note.

## Change to the check
- A `staleNext` hook: the next poll's answer is held (with the phase it read) until the arm releases it. Arms 3a4 and 3a5 use it.
- A `pollsHeld` flag: while set, GET /api/connect answers 503, which acctFlowWatch treats as a missed poll (`if (!res.ok) return;`).
- Arm 3a3 sets it, waits 1.5 s so any poll answered before the hold is read, presses Stop, reads the line, then releases the polls and checks ended / empty field / Stopped as before.

## Rejected
- Longer timeouts or retries: still a race.
- Changing web/index.html to keep the line longer: changes shipped behaviour for a test. (The page change on this branch is for the separate product race below, not to suit the check.)

## Measured
- Hold only (b76a81a24c): 10 of 10 clean (57 passes each); control (product says "still waiting" on an error answer) fails the three 3a3 assertions.
- With the guard and 3a4 (744fb5e36d): 10 of 10 clean (63 passes each); control (main's web/index.html, no guard) fails 3a4's two assertions both runs with an empty note.
- With the live-step-only guard and 3a5 (4efb25bce5): 8 of 8 clean (69 passes each); controls: main's page fails 3a4 (empty note), the blanket-drop guard fails 3a5 (says Stopped). Full suite 4868 pass, 0 fail.
- With the unit arms (5fc127ebaa): 3 of 3 clean (69 passes each); full suite 4872 pass, 0 fail. Unit arms: removing the guard fails the live-step arm only; the blanket guard fails the connected arm only.
- The unit arms drive the guard with a stand-in bump; the Stop handler's own two bumps (before sending, after the answer) are pinned by source order, not by a behavioural arm.
- With the deterministic 3a4 read and the second-bump unit arm (71b77c81d0): 5 of 5 clean (69 passes each); main's page fails 3a4 (empty note); full suite 4873 pass, 0 fail. On a Stop that never reaches Kosmos only the first bump runs, which lets polls asked meanwhile paint, as they should.
