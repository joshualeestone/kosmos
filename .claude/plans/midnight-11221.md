# midnight-11221: 'a move today says today' passes in the first minute after midnight (kosmos#11221)

## Finished looks like
web.autobalance-quiet-9795.test.js passes at any time of day, including the first minute after local midnight, and
still fails if the page stops saying "today" for a move made today.

## The change
The test's move was `Date.now() - 60000`. In the first minute after local midnight that is yesterday, so the page
correctly said "Dec 15" and the test failed (PR #11205's CI, 00:01 UTC). Now it is
`Math.max(Date.now() - 60000, new Date().setHours(0, 0, 0, 0))`: a minute ago, but never before local midnight.
Test-only; web/index.html is unchanged (its behaviour was right).

## Checked
- 13/13 tests in the file pass at the real time.
- With the test's clock faked to 00:00:30 local (a --require preload replacing Date), the old test fails this check and
  the new one passes it. The preload does not reach the vm realm the page runs in, which kept the real clock, so this
  checks the input (the move falls on the same local day as the clock the page reads), not the page running at midnight. A second test ("one account is said...") fails in BOTH arms under the fake, because it sets a stop
  time from the fake clock that the page compares against the real one: an artifact of the fake, not of this change.

## Rejected
- `at: Date.now()`: also right, but a move "a minute ago" is closer to what the test meant.
- Changing the page's day helper: it was right; the test was wrong.

## Weakest premise
That a run crossing midnight between computing movedToday and the page reading its own clock (microseconds) is
negligible. It is not closed, only made a microsecond window instead of a whole minute.

## What would change my mind
A failure of this test after the change: then the page reads time in another way than the test assumes.
