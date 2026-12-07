# kosmos#10328: the "older than the sending period" test no longer depends on the clock

## What was seen
Pull request #10326, job "suite (node linux 3/3)", 2026-12-07: `engine/communityedit-5574.test.js` line 261 failed, got
`changed`, expected `queued_not_going`. Nothing else in the shard failed and #10326 does not touch the file.

## Cause
The test made a comment and then turned sending on, both stamped by the real clock. `communitysend.js` sends a row whose
time is at or after the period's start. In the same millisecond the row is inside the period, the sweep sends it, and
the edit of a sent row reads `changed`.

## Change (test only)
Pin Date with the test's mock timers and move it on one second before sending starts.

## Measured
| clock pinned | result |
|---|---|
| not moved between the row and the period start | fails, with the outcome seen in CI |
| moved on one second | passes |
| whole file | 19 of 19 |

## Rejected
- Changing the product's rule: a row at the period's start should go.
- A sleep: slower, and still the real clock.

## Weakest premise
That the hosted failure was this race: it matches in outcome, but that run's clock cannot be read.

## Review
One blind round (Sonnet, whole branch): converged, no blocker or warning. One NIT left as is: the clock is pinned from
the top of the test, which also pins the held row's time; that half reads no clock. The proof file and the pre-PR guards
are stamped when the pull request opens (after #10326 is on main), on the head rebased then.
