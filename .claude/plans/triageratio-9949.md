# triageratio-9949: the answered-label chain ratio test, longer and interleaved

Addresses #9949 (the timing test failure reported on the card, 2026-12-10: run 48671603815, "suite (node linux 3/3)",
60.0 ms against 17.8 ms, ratio 3.4 where the limit is 3, on a branch that does not touch the code).

## Finished means

- `engine/feedback-triage.test.js` "a chain of answered labels twice as long costs about twice as much" times a chain of
  at least 17,920 labels and one twice as long, in turn, least of five each; the shorter chain is doubled (up to 16 times)
  until it costs at least 60 ms. The 3x line is unchanged; the 16 ms floor is gone (the shorter chain is never near it).
- A quadratic stand-in at the real cost level still fails the check (control below), and the real code passes.
- Test only: no change to engine/feedback-triage.js.

## Calls made

- Longer chains. Fleet Mac, least-of-five CPU ms: 9.0 / 13.3 / 27.3 / 54.7 / 114.5 for 2,240 / 4,480 / 8,960 / 17,920 /
  35,840 labels. The old pair sat near the 16 ms floor (ratio 1.44, mostly overhead), so one slow read was a large share.
- Sized by cost, not by a fixed length (challenge iterations 1 and 3): Windows counts CPU time in steps of about 15.6 ms.
  With least of five, the shorter chain can read a whole step low and the longer a whole step high. If the shorter chain
  costs s steps, the check holds as long as ceil(2s) < 3 floor(s), which is true for every s of 3 or more (about 47 ms)
  and can fail between 2.5 and 3. A fixed 17,920 labels costs about 3.5 to 3.7 steps on the Mac, so a runner about 20%
  faster would fall back below 3. The test therefore doubles the chain until the shorter one costs at least 60 ms, which
  makes the margin a property of the test rather than an assumption about the runner. The cap (16 times, 286,720
  labels) only matters on a machine 16 times faster than the Mac. 60 ms rather than 50 (challenge iteration 4): 50 is
  only 3.2 steps, too close to 3. The sizing read and the measured read time the same prebuilt string, so the sizing read
  carries no extra string-building cost.
- In turn: the two chains are timed alternately inside one loop. What that buys is narrow: a slow stretch lasting the
  whole loop can no longer cover the five longer reads while sparing the shorter ones. It does not change the odds that
  one side's five reads are all slow. `process.cpuUsage()` counts the whole process, so background GC set off by the
  longer chain can be charged to the next shorter read; that pushes the ratio down (toward passing), never up.
- Rejected: raising the 3x line (would weaken the quadratic catch, which reads about 4); a bigger floor (on a fast runner
  it would hide a quadratic chain whose shorter sample costs less than the floor); a fixed longer length (pays the cost on
  every machine, and is still an assumption about the slowest).

## Control (run 2026-12-11 on the fleet Mac)

Quadratic stand-in: a function that scans the rest of the text from every label position (`s.indexOf('zz', i)` for each
i in steps of 18, three passes), so its cost grows with the square of the chain. At 17,920 / 35,840: 136.9 / 541.4 ms,
ratio 3.96, check fails. Real classify: 57.5 / 114.5 ms, ratio 1.99, passes. Test time on the Mac, run alone: 1.26 to 1.27 s
over three runs with the 60 ms sizing (17,920 labels reads about 55 ms, so it doubles once). When the code really is quadratic the shorter chain
is already over 60 ms, so nothing doubles, and the test costs about 25 times the shorter read (5 sizing reads, then 5 of
each chain, the longer at four times): by that arithmetic about 3.4 s for the 137 ms stand-in (estimated, not run), still far under the runner's test timeout.
An earlier, cheaper stand-in (11.7 ms for the shorter chain) was hidden by the 16 ms floor (2.89): the floor can mask a
quadratic chain only when the shorter chain costs under 16 ms, which the real code does not at these lengths.

## Weakest part

The failure was seen once; "runner noise" is a reading, not proven. The sizing loop reads the shorter chain's cost once
(least of five) before the measured loop, so a run that is slow during sizing and fast during measurement could still
measure under 47 ms; that needs a five-read slow spell followed by a five-read fast one. If the ratio fails again at these lengths, the code (or the runner's CPU accounting) needs a
real look, not a longer chain.
