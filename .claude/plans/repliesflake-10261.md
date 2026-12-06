# repliesflake-10261: the slow-profile test without a wall clock (kosmos#10261)

Filed by Ice Cream Kitty 2026-12-06 15:30 CST: `engine/repliesall-7811.test.js`, "a slow profile leaves the older posts
to the next read, and says so", asserted the read took under 900 ms and failed at 1485 ms on a loaded CI runner.

## Finished looks like
The test proves the same behaviour with no wall-clock deadline, so runner load cannot fail it: the read gave up on the
slow profile, stopped the request, and kept the 50 ms limit it was given rather than the code's 1000 ms ceiling. Each
check goes red on a broken read.

## Change (test only)
- A counter of slow profile answers that ran their whole 1200 ms delay: must be 0.
- The abort count: must be 1 (unchanged).
- A 600 ms marker timer, armed by the stub fetcher as the profile request starts (the same synchronous turn as the
  read's own 50 ms timer), reads the abort count when it fires: must be 1. Timers fire in expiry order however late the
  loop is, and the abort follows the 50 ms timer in microtasks.

## Rejected
- Only dropping the 900 ms line (the card's first option): a read that ignored its limit and gave up at the 1000 ms
  ceiling would then pass (review round 1).
- A relative deadline (`< slowProfileMs`): still a wall clock, still load-dependent.
- Arming the marker at the test's start: a long stall in the read's setup could expire it first (review round 2).

## Proven
Passes as written (21 of 21 in the file). Red on: a read that waits the profile out and aborts after; a read using the
1000 ms ceiling instead of its limit.

## Weakest premise
That 600 ms is a fine enough line: a read that gave up between 50 and 600 ms would still pass. Only the ceiling, the
likely mistake, is caught.
