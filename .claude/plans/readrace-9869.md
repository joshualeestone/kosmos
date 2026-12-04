# kosmos#9869: an iPhone logic check whose order depended on the scheduler

## What failed

`CONTROL: the read in the air landed while the pull waited` in `ios/LogicTests/main.swift` went red once on a pull
request that does not touch it, and passed on five other runs (measured on the card by its filer).

## Why

The test needs three things to happen in one order: a status read already in the air lands, then the pull ends (when
its stars answer), then the loop's next read lands. The fake held that order only by yield counts: the read in the
air answers after 1000 `Task.yield()` calls, the stars after 1100, the next read after 2000. Yield counts are a pace,
not an order: how many turns one task gets before another is not fixed, least of all on a busy runner.

## The change

`FakeBoardWorld` gains two holds, used after the yield counts: `starsUntil` (the next stars read also waits until a
condition is true) and `statusUntil[N]` (the status read begun as number N waits until its condition is true). Each
gives up after `HOLD_TURNS` so a broken client fails the check and does not hang the suite.

The test then states its order: the stars answer only once the read in the air has landed and the loop's next read
has begun; that next read answers only once the pull has ended. The yield counts stay as the usual pace.

Only the test file changes. Nothing in the app.

## Measured

- The suite as changed, three runs through the queue: PASS 3011/3011 each.
- Control: a copy where the stars answer EARLY (900 yields, before the read in the air's 1000), which is the order a
  busy runner can produce. Without the holds: `FAIL CONTROL: the read in the air landed while the pull waited`, the
  card's exact check. With the holds: that check passes. (Both copies also fail six checks that read `web/index.html`
  by a path relative to the test file; they are the same six in both and come from running a copy outside the
  repository.)

## Calls

- Holds added after the yields, not instead of them: a hold can only delay an answer, so no other test's order moves.
- Rejected: raising 1100 to a larger number. It widens the margin and keeps the race.
- Rejected: the card's other suggestion (wait for `statusStarted` before the pull). The test already does that for
  the first read; the race is at the other end.

## Weakest premise

That the one red on CI was this order and not something else. The log on the card shows only the check's name. The
control shows this order produces exactly that red; it does not show the CI run took it.

## Known limits

Other tests in this file that order things by yield counts alone (`starsYields = [400]`, `[600]`, `[2000]`) are not
changed. They compare one delayed answer against prompt ones, a wide margin, and none has been seen red.
