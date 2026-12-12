# triageratio-9949: the answered-label chain ratio test, longer and interleaved

Addresses #9949 (the timing test failure reported on the card, 2026-12-10: run 48671603815, "suite (node linux 3/3)",
60.0 ms against 17.8 ms, ratio 3.4 where the limit is 3, on a branch that does not touch the code).

## Finished means

- `engine/feedback-triage.test.js` "a chain of answered labels twice as long costs about twice as much" times chains of
  17,920 and 35,840 labels, in turn, least of five each; the 3x line and the 16 ms floor are unchanged.
- A quadratic stand-in at the real cost level still fails the check (control below), and the real code passes.
- Test only: no change to engine/feedback-triage.js.

## Calls made

- Longer chains. Fleet Mac, least-of-five CPU ms: 9.0 / 13.3 / 27.3 / 54.7 / 114.5 for 2,240 / 4,480 / 8,960 / 17,920 /
  35,840 labels. The old pair sat near the 16 ms floor (ratio 1.44, mostly overhead), so one slow read was a large share.
- Why 17,920 and not 8,960 (challenge iteration 1): Windows counts CPU time in steps of about 15.6 ms. With least of five,
  the shorter chain can read a whole step low and the longer a whole step high. If the shorter chain costs s steps, the
  check holds as long as ceil(2s) < 3 floor(s), which is true for every s of 3 or more (about 47 ms). At 8,960 labels the
  shorter chain costs 1.5 to 2 steps on the Mac, where the rounding alone could fail it (the reviewer put it near 13% a run
  on a Mac-speed Windows runner). At 17,920 it costs about 3.7 steps on the Mac, and a CI runner is assumed to be no faster than that.
- In turn: the two chains are timed alternately inside one loop. What that buys is narrow: a slow stretch lasting the
  whole loop can no longer cover the five longer reads while sparing the shorter ones. It does not change the odds that
  one side's five reads are all slow.
- Rejected: raising the 3x line (would weaken the quadratic catch, which reads about 4); a bigger floor (on a fast runner
  it would hide a quadratic chain whose shorter sample costs less than the floor).

## Control (run 2026-12-11 on the fleet Mac)

Quadratic stand-in: a function that scans the rest of the text from every label position (`s.indexOf('zz', i)` for each
i in steps of 18, three passes), so its cost grows with the square of the chain. At 17,920 / 35,840: 136.9 / 541.4 ms,
ratio 3.96, check fails. Real classify: 57.5 / 114.5 ms, ratio 1.99, passes. Test time about 0.9 s of CPU on the Mac.
An earlier, cheaper stand-in (11.7 ms for the shorter chain) was hidden by the 16 ms floor (2.89): the floor can mask a
quadratic chain only when the shorter chain costs under 16 ms, which the real code does not at these lengths.

## Weakest part

The failure was seen once; "runner noise" is a reading, not proven. The Windows argument assumes a Windows runner is no
faster than the fleet Mac. If the ratio fails again at these lengths, the code (or the runner's CPU accounting) needs a
real look, not a longer chain.
