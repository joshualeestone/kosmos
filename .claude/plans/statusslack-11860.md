# statusslack-11860: make the "fresh but within a second of aging" test deterministic

Card: kosmos#11860. Test only; no product change.

## Cause
engine/status.sessions-gathered-9486.test.js, test "slice 14 review 1", set `Date.now = realNow() + offset`.
The fake tmux sleeps 0.6 s, the test then moves the offset by 1500 ms and expects a plain reader
(SESSION_CACHE_MS = 2000) to still use the list. Real time spent between the read's return stamp and the
next reader counted too, so 500 ms of runner time (seen once on a loaded Linux shard, test took 2445 ms)
aged the list and a second read followed.

## Change
The test clock is `base + offset` with no real time in it. To keep the test able to tell a return stamp
from a start stamp, the offset moves by 600 ms right after `sessionsForGather()` is called (it starts tmux
before its first await) and before the call is awaited. Round 1 replaced a 300 ms timer, which could lose
its race to the child's completion on a stalled loop.

## Measured (mutants, run alone, file restored after)
- 600 ms busy stall after the stamp: old test red (2 !== 1), new test green.
- start stamp instead of return stamp: new test red (2 !== 1).
- no refill margin (WITHIN = CACHE): new test red ("not refilled by the route").
- the whole file: 11 of 11 pass.

## Weakest premise
That `sessionsForGather` takes any start stamp before its first await. Measured: a start-stamp mutant goes red.
