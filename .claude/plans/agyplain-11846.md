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
bridges.board-proof-1765.test.js: the report arms' listener answers the proof at 0.3 of the bound (450 ms, 300 ms
of room for agy and muse, 1000 ms for codex). The guarded bug still fails: a deadline restarted after the proof
lands at 0.3 + 1 of the bound against the 1.15 threshold. Measured with that mutant in bin/agy-report-bridge.js
(the deadline moved after mayCarry): both agy arms fail at about 1980 ms against 1725.

Not changed: the keep arms (0.45, an in-process fetch stub with no real listener, so no socket under load), and
the product.

## Rejected
- Recording it as runner noise: the card counts noise as still open, and the room here was a fixed 150 ms.
- Scaling by KOSMOS_TEST_TIME_SCALE: the bound is a product constant, so the room is what can move, not the bound.

## Weakest premise
That load alone made the proof late. The run logs nothing between the proof and the refusal, so this is the only
cause consistent with a pass alone and the mechanism reproduced; it is reasoned from the arithmetic, not observed
on that runner.
