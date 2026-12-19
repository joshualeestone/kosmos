# sameclock-11510: holdstale control no longer flakes on a same-millisecond clock

Card: kosmos#11510 (claimed by barondraxum).

## Problem

`engine/holdstale.test.js`, test "#6209 part 3 review 4", takes `t0 = tasks.lastActivityOf(...)` from the fixture,
then records a `said` message and asserts the last activity moved (`notStrictEqual`). `taskchat.record()` stamps
`new Date().toISOString()`. On a fast runner the record lands in the same millisecond as `t0`, so the control reads
"did not move" although the code is right. Seen on PR #11509, suite (node linux 3/3), run 50447726968.

## Change

Test only. Before recording the control's `said` message, wait until `Date.now()` is past `Date.parse(t0)` (a busy
wait of under a millisecond). `record()` uses `new Date()`, so stubbing `Date.now` would not reach it; giving the
record an explicit time would need an engine change for a test. The wait is guarded by `Number.isFinite`, so a
non-time `t0` does not spin.

## Not changed

The test's real assertion (a hold-stale note does not move the last activity) is untouched. No engine code changes.

## Proof it still guards

- The file passes 21 of 21.
- Mutant: the control records a `hold-stale` note instead of `said`; the control fails ("control: a message did
  not move the last activity"), pass 0 fail 1.
