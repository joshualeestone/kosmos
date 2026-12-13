# ninewin-10991: the #10696 arm's window (kosmos#10991)

## What
render-tasks-view-3559's #10696 arm dated the holder's room post after the latest 9am, but a 9am slot counts as missed
only after the 15-minute miss grace (engine/taskrepeat.js MISS_GRACE_MS). From 9:00 to 9:15 runner time the latest
MISSED slot is yesterday's, so the post fell outside it and the arm failed. CI runners are UTC, so that is 03:00 to
03:15 CST: PR #10965's browser-checks hit it at 09:08:22Z.

The fix steps back a day while 9:00 plus the grace is later than now. Test-only; the product is right.

## Proof (both arms, at 10:00Z with TZ=Etc/GMT+1, so 9:00 local)
- origin/main: FAIL, "Missed 2 runs, the latest due yesterday at 9am ... Next tomorrow at 9am." (the CI line), rc=1.
- this branch: PASS, "No run is recorded for 2 runs ... Rex posted m10696 ...", whole check rc=0.

## Rejected
- Exporting MISS_GRACE_MS for the check: one literal with a comment naming it is enough for a test, and an export
  widens the engine's surface for a test's sake.

## Weakest premise
That the grace for a daily 9am rule is the full 15 minutes: missGraceFor caps it at a quarter of the gap, which for a
daily rule is far above 15 minutes, so the cap does not bite.
