# #9388: muserun's "the launcher has exited" case gives its launcher time to start

Card: https://github.com/joshualeestone/kosmos/issues/9388 (seen once on Mortals, 07:24 CST 11-29, on a branch that does not touch the file).

## Cause
engine/muserun.test.js, "#3939 round 3: once the launcher has exited, its group is never signalled": the turn has a
500 ms timeout, and under load the stand-in launcher may not start and write its pid inside it, so the control
("the launcher ran") had nothing to measure.

## Fix
As the file's own turnThatStarted does for the other arms: the turn is tried again, up to 5 times inside 4 s, until the
launcher is seen to have run, each try from a clean slate (both pid files removed, the recorded group signals cleared,
a try's helper stopped). Then the same assertions, on the try where the launcher ran. The control still fails when the
launcher never runs (every try then fails it).

## Weakest premise
That 5 tries in 4 s is enough on a loaded runner; it is the bound turnThatStarted already uses for the same reason.

## Measured
node --test engine/muserun.test.js 23/23.

## Review (sonnet, 08:1x CST 11-29): no BLOCKER, no MAJOR, 3 MINOR.
- M fixed: a failed try's helper could start late and be overwritten by the next try's, outliving the test: every try's helper is kept and all are stopped in finally (stopIfAlive ignores a non-pid and kills only a live process).
- M kept: the 4 s deadline is checked before a try, as turnThatStarted's (bounded by the 8 s test timeout); the time, the TIMED_OUT and the group check run on the try where the launcher ran (the same trade-off as the file's other arms; a launcher that never runs still fails the control).
- Loop ends here.
- Measured: node --test engine/muserun.test.js 23/23.
