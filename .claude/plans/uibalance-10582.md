# kosmos#10582: rebalance the iPhone "ui tests (sample board)" halves

## Finished looks like
Half 1/2 of the lazy-arm UI tests runs well inside its 75-minute job limit on main (both halves at or under about 60 minutes in
three runs in a row on main), read from the job start and end times.

## The defect
#10351 (kosmos#10345) moved KeyboardSlideUITests and TextSizeUITests into 1/2 to unload 2/2. Since then 2/2 runs 45 to
53 minutes, but 1/2 runs 60 to 66 (main runs 48094331669, 48215590561, 48217982331). Per-class test time from run
48217982331's logs (summed from each test case's own seconds): 1/2 held 52.3 minutes of tests, 2/2 held 39.2. The jobs
add about 6 to 14 minutes of setup to their tests (job time minus test time, both halves).

## The call
Move KeyboardSlideUITests (6.4 minutes in that run) back to 2/2. Test time becomes about 45.9 and 45.6 minutes, so each
job should run about 52 to 60 minutes with setup.

## Rejected
- AttachMenuUITests (6.5 min): the script's own note says it must run right after the opener class, and it failed when
  it met the simulator's cold start first. Moving it changes what runs after the opener in 2/2.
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
