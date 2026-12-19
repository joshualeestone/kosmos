# sameclock-11510: holdstale control no longer flakes on a same-millisecond clock

Card: kosmos#11510 (claimed by barondraxum).

## Problem

`engine/holdstale.test.js`, test "#6209 part 3 review 4", takes `t0 = tasks.lastActivityOf(...)` from the fixture,
then records a `said` message and asserts the last activity moved (`notStrictEqual`). `taskchat.record()` stamps
`new Date().toISOString()`. On a fast runner the record lands in the same millisecond as `t0`, so the control reads
"did not move" although the code is right. Seen on PR #11509, suite (node linux 3/3), run 50447726968.

## Change

Test only. `lastActivityOf` moves only on a strictly later time, and `t0` is the task's wall-clock creation time, so a
record in t0's own millisecond cannot move it whatever its kind. That hides two things on a fast runner: the control
reads "did not move" (the flake seen), and the real assertion (a hold-stale note does not move it) passes even with
the exclusion deleted. So a small `pastT0()` waits for the clock to pass `t0` before EACH record, capped at 50 ms so a
clock stepped backwards cannot hang the test. `record()` uses `new Date()`, so stubbing `Date.now` would not reach it,
and giving the record an explicit time would need an engine change for a test.

## Not changed

The test's real assertion (a hold-stale note does not move the last activity) is untouched. No engine code changes.

## Proof it still guards

- The file passes 21 of 21. A green run alone cannot show the race is closed (it needs the same millisecond); the
  wait's exit condition is what closes it.
- Mutant on the real assertion: `'hold-stale'` removed from the exclusion list in engine/tasks.js; the test fails
  ("the note moved the task's last activity"), pass 0 fail 1. Restored after.
- Mutant on the control: it records a `hold-stale` note instead of `said`; the control fails ("control: a message
  did not move the last activity"), pass 0 fail 1.
