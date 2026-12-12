# triageratio-9949: the answered-label chain ratio test, longer and interleaved

Addresses #9949 (the timing test failure reported on the card, 2026-12-10: run 48671603815, "suite (node linux 3/3)",
60.0 ms against 17.8 ms, ratio 3.4 where the limit is 3, on a branch that does not touch the code).

## Finished means

- `engine/feedback-triage.test.js` "a chain of answered labels twice as long costs about twice as much" times a chain of
  at least 17,920 labels and one twice as long, in turn, least of five each. The 3x line and the 16 ms floor are kept.
- A quadratic stand-in at the real cost level still fails the check (control below), and the real code passes.
- Test only: no change to engine/feedback-triage.js.

## Calls made

- Longer chains. Fleet Mac, least-of-five CPU ms: 9.0 / 13.3 / 27.3 / 54.7 / 114.5 for 2,240 / 4,480 / 8,960 / 17,920 /
  35,840 labels. The old pair sat near the 16 ms floor (ratio 1.44, mostly overhead), so one slow read was a large share.
- Sized by cost (challenge iterations 1, 3, 4, 5, 6). Windows counts CPU time in steps of about 15.6 ms. With least of
  five, the shorter chain can read a whole step low and the longer a whole step high. If the shorter chain costs s steps,
  at a real ratio r the check needs ceil(r s) < 3 floor(s). At r = 2 (the unscaled 17,920-label pair) that holds for
  every s of 3 or more (and for s from 2 to 2.5) and fails for s just under 3. A rescaled run measures where the real
  ratio is about 2.5 (table below), and at r = 2.5 it holds in every case only from about 5 steps (78 ms): it can fail
  for s just under 5 or 6 when every longer read rounds up (post-cap reader, measured counterexamples s = 4.9 and 5.9).
  That needs all five longer reads to round up, so it is a thin case, not a likely red; raising the target would not
  remove it, because the ratio depends on length, not on the target. So the pair
  is timed at 17,920 labels; if the shorter chain's own least-of-five reading is under 50 ms, the pair is timed once more,
  scaled by the power of two that reading says brings it to 50 ms, at most 16 times. Sizing from the measured reading
  rather than a separate sizing read (iteration 6) means noise in a sizing read can no longer skip the scaling, and on
  the Mac, where nothing scales, there are no extra reads at all.
- Why 50 ms is enough on Windows: a Windows reading is a whole number of steps, so a reading of 50 ms or more is at
  least 4 steps (62.5 ms), and a least-of-five reading of 4 steps means the true cost is above 3 steps. Any threshold
  between 47 and 62.5 ms behaves the same there. 60 ms (tried in iteration 4) bought nothing on Windows and, on the Mac,
  sat right on the 17,920-label cost (55 to 58 ms), so noise decided whether the run doubled (1.2 s or 2.7 s).
- At the 16x cap (a machine more than 16 times faster than the Mac) the shorter chain can cost under 50 ms; the 16 ms
  floor is kept for that case, so a reading of 0 cannot fail the check.
- In turn: the two chains are timed alternately inside one loop. What that buys is narrow: a slow stretch lasting the
  whole loop can no longer cover the five longer reads while sparing the shorter ones. It does not change the odds that
  one side's five reads are all slow.
- Rejected: raising the 3x line (would weaken the quadratic catch, which reads about 4); a bigger floor (on a fast runner
  it would hide a quadratic chain whose shorter sample costs less than the floor); a fixed longer length (pays the cost on
  every machine, and is still an assumption about the slowest).

## Control (run 2026-12-11 on the fleet Mac)

Quadratic stand-in: a function that scans the rest of the text from every label position (`s.indexOf('zz', i)` for each
i in steps of 18, three passes), so its cost grows with the square of the chain. At 17,920 / 35,840: 136.9 / 541.4 ms,
ratio 3.96, check fails. Real classify: 57.5 / 114.5 ms, ratio 1.99, passes. Both cost over 50 ms at 17,920 labels, so
neither is rescaled on the Mac.

The rescale pass, exercised in a scratch copy of the loop with the target raised so it runs (200 ms for the real code,
400 ms for the stand-in): both rescaled to 71,680 labels on the second pass; real 262.2 / 677.8 ms, ratio 2.59, passes;
stand-in 2199.7 / 8779.5 ms, ratio 3.99, fails.

Real ratio by length on the Mac (least of five, one run): 17,920: 1.97; 35,840: 2.19; 71,680: 2.46; 143,360: 2.25;
286,720: 2.25. Longer chains read above 2, so a rescaled run has less margin under 3 than an unscaled one.

Test time on the Mac, the test run alone: 0.90 to 0.91 s over three runs (one pass). When the code really is quadratic,
on a Mac-speed machine the shorter chain is already over 50 ms, so there is one pass, costing about 25 times the shorter
read (5 of each chain, the longer at four times): by that arithmetic about 3.4 s for the 137 ms stand-in (estimated, not
run). On a machine many times faster the rescale (which assumes linear cost) can scale a quadratic chain 8 or 16 times;
the reviewer's estimate for a 16x machine is about 14 s. It still fails, and the runner's per-test limit is 600 s
(tools/run-tests.sh).

The likeliest real regression, the depth bound in rewriteAnsweredLabels removed (engine/feedback-triage.js, `d >= 4`),
recurses once per label: measured in a scratch copy, 2,240 labels ran (76.3 ms) and 4,480 and 17,920 threw RangeError
(maximum call stack). So it fails this test by overflow, as it already did at the old longer chain of 4,480 labels; the
ratio catches a quadratic chain that does not recurse, as the stand-in shows.

## Weakest part

The failure was seen once; "runner noise" is a reading, not proven. A rescaled run (a runner faster than the Mac) is
measured where the real ratio reads about 2.2 to 2.6 rather than 2, so its margin under 3 is smaller; and the rescale is
chosen from a reading that noise can only push up, so it can undershoot 50 ms. If the ratio fails again at these
lengths, the code (or the runner's CPU accounting) needs a real look, not a longer chain.
