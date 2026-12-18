# daypoll-11442: the day poll test no longer fails in the first 31 seconds after midnight

Card: kosmos#11442 (tests only).

## Cause
`web.yourday-9944.test.js`, "a read that could not read is tried again after 30 seconds, a good one after 10 minutes", set
`readAt` to 31 seconds before the real clock. In the first 31 seconds after midnight that is yesterday, so `tskDayPoll`
(web/index.html) rightly re-reads, and the control `reads === 1` failed (CI on PR #11439 at 00:00:25 UTC).

## Change (test only; the page is unchanged)
- The poll is run with a `Date` pinned to a time the test chooses, passed in as the function's `Date`, so `Date.now()` and
  `new Date()` inside `tskDayPoll` read that time. The two existing checks run at noon today.
- A third check runs at 00:00:25 with a good read 31 seconds old and expects a second read: the midnight behaviour the
  failure came from, now pinned on purpose.
- Rejected: clamping the read time to midnight, as kosmos#11221 did. In the first 30 seconds after midnight there is no time
  both over 30 seconds old and on the same day, so it cannot work here. Rejected: skipping on a different day, which turns
  the test off once a day.

## Checks
- The file: 21 of 21 pass.
- Faked process clock at 00:00:25 local: main's test fails ("CONTROL: a good read is not repeated after 31 seconds"); this
  branch's passes.
- Page with `|| crossed` removed: the new third check fails, so it can see the page stop re-reading at midnight.
