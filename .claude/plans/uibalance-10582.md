# kosmos#10582: rebalance the iPhone "ui tests (sample board)" halves

## Finished looks like
Half 1/2 of the lazy-arm UI tests runs well inside its 75-minute job limit on main (both halves at or under about 60 minutes in
three runs in a row on main), read from the job start and end times.

## The defect
#10351 (kosmos#10345) moved KeyboardSlideUITests and TextSizeUITests into 1/2 to unload 2/2. Since then, on main, 1/2
took 66.0, 61.0 and 60.4 minutes (runs 48094331669, 48215590561, 48217982331), and 2/2 took 47.5, 44.8 and 45.4 in
those runs and 53 and 47 in 48072495026 and 48241280082. Per-class test time from run 48217982331's logs (summed from
each test case's own seconds): 1/2 held 52.3 minutes of tests, 2/2 held 39.2. In that same run setup was 8.1 minutes
(1/2) and 6.2 (2/2), job time minus test time.

## The call
Move KeyboardSlideUITests (6.4 minutes in that run) back to 2/2. Test time becomes about 45.9 and 45.6 minutes, so with
that run's setup each job should take about 52 to 54 minutes. The finish line above is 60, to leave room for slower
runners than that one.

## Rejected
- AttachMenuUITests (6.5 min): the script's note records it failing when it was a half's first class and met the
  simulator's cold start. It is not first in either half today, but it has that history and KeyboardSlideUITests,
  which ran in 2/2 until #10351, has none.
- TaskPageActionsUITests (10.9 min): overshoots, 2/2 would hold about 50 and 1/2 about 41.
- A third half: another hosted Mac on every run, which the UI line cannot spare.
- Raising the limit: hides the growth rather than splitting it.

## Weakest premise
One run's per-class times. TextSizeUITests (9.7 min, in 1/2) is being changed by #10581, which could make it shorter or
longer; if #10581 lands and 1/2 shifts again, move a class by the same rule.

## What would change my mind
Two main runs where 2/2 goes over about 60 minutes after this lands: then the move overshot and a smaller class should
go instead.

## Verification
- ios.ui-sample-shard-9582.test.js and -8453 pass (10 tests): every named class exists, both halves together are the
  whole list, the UIKit halves are untouched.
- UI_SAMPLE_PRINT_CLASSES=1 shows KeyboardSlideUITests in 2/2 and not in 1/2.
- The job times themselves can only be read from CI runs on main, after merge.
