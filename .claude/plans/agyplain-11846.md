# agyplain-11846: the #1765 agy report bound check flaked under load (kosmos#11846)

## What failed
The nightly plain-arm suite (run 51760957126, main c1c761fc4e) went red on one check:
`#1765 agy report: a slow proof and a stalled report still end within the report's bound`, with
"agy report never attempted the report". The run's own header says load 10.43 on 10 cores, time scale 2.09x.
The file passes alone (23 of 23 on this Mac with AGENT_WORKFORCE_HOME unset).

## Why
bin/agy-report-bridge.js gives the board proof half its 1500 ms report bound (750 ms). The test's listener
answered the proof at 0.4 of the bound (600 ms), leaving 150 ms for the answer to reach the child and be checked.
Under a 2x load that was not enough: the proof timed out, so the bridge refused to carry the token and never sent
the report. Measured: answering at 0.52 of the bound gives the nightly's exact message.

## Change
bridges.board-proof-1765.test.js, the report arms only:
- The listener answers the proof at 0.3 of the bound (450 ms): at most 300 ms of room for agy and muse, at most
  1000 ms for codex. "At most" because the bridge's cutoff starts before the child dials, and that dial time grows
  with load too.
- The bound check allows 1.2 of the bound, up from 1.15 (225 ms to 300 ms for agy), for the child's exit after the
  abort, which is the second load-sensitive margin in the same test.
The guarded bug still fails, by construction: a deadline restarted after the proof cannot end before 0.3 + 1 of
the bound after the proof request, past 1.2. Measured with that mutant in bin/agy-report-bridge.js (the deadline
moved after mayCarry): both agy arms fail at about 1980 ms against 1800.

What the test now lets through, accepted: a proof cutoff shrunk to anything above 0.3 of the bound, and a report
timer padded by up to about 0.2 of the bound less the exit time. The restarted deadline is still caught with 0.1 of
the bound to spare (150 ms for agy and muse, 500 ms for codex), and load only adds to that.

Not changed: the keep arms (0.45, an in-process fetch stub with no real listener, so no socket under load), and
the product.

## Rejected
- Recording it as runner noise: the card counts noise as still open, and the room here was a fixed 150 ms.
- Scaling by KOSMOS_TEST_TIME_SCALE: the bound is a product constant, so the room is what can move, not the bound.

## Weakest premise
That load alone made the proof late. The run logs nothing between the proof and the refusal, so this is the only
cause consistent with a pass alone and the mechanism reproduced; it is reasoned from the arithmetic, not observed
on that runner.
