# triageratio-9949: the answered-label chain ratio test, longer and interleaved

Addresses #9949 (the timing test failure reported on the card, 2026-12-10: run 48671603815, "suite (node linux 3/3)",
60.0 ms against 17.8 ms, ratio 3.4 where the limit is 3, on a branch that does not touch the code).

## Finished means

- `engine/feedback-triage.test.js` "a chain of answered labels twice as long costs about twice as much" times chains of
  8,960 and 17,920 labels, in turn, least of five each; the 3x line and the 16 ms floor are unchanged.
- A quadratic stand-in at the real cost level still fails the check (control below), and the real code passes.
- Test only: no change to engine/feedback-triage.js.

## Calls made

- Longer chains (the card's suggestion): fleet Mac least-of-five CPU ms 9.0 / 13.3 / 27.3 / 54.7 for 2,240 / 4,480 /
  8,960 / 17,920. The short pair sat near the 16 ms floor, so one slow moment was a large share of a sample.
- Interleaved: the two chains are timed in turn inside one loop, so a slow stretch of the runner tends to land on both.
- Rejected: raising the 3x line (would weaken the quadratic catch, which reads about 4); more than five tries (longer
  samples already cost about 0.4 s for the test).

## Control (run 2026-12-11 on the fleet Mac)

Quadratic stand-in (each label scans the rest), shorter chain 34.0 ms: ratio 4.00, check fails. Real classify 27.4 /
58.3 ms: ratio 2.13, passes. A first stand-in that cost 11.7 ms was hidden by the 16 ms floor (2.89): the floor can mask
a quadratic chain only when the shorter chain costs under 16 ms, which the real code does not at 8,960 labels.

## Weakest part

The failure was seen once; "runner noise" is a reading, not proven. If the ratio fails again at these lengths, the code
(or the runner's CPU accounting) needs a real look, not a longer chain.
