# kosmos#10582: rebalance the iPhone "ui tests (sample board)" halves

## Finished looks like
Both halves of the lazy-arm UI tests run at or under about 60 minutes, well inside their 75-minute job limit, in
three main runs in a row, read from the job start and end times.

## The defect
#10351 (kosmos#10345) moved KeyboardSlideUITests and TextSizeUITests into 1/2 to unload 2/2. Five main runs since
(48072495026, 48094331669, 48215590561, 48217982331, 48241280082), job time from each job's start and end:
1/2 took 37.3, 66.0, 61.0, 60.4 and 47.5 minutes (the last ended red on a test); 2/2 took 52.8, 47.5, 44.8, 45.4 and 47.4.

Test time, summed from each test case's own seconds in the job logs, swings too. Part of it is runner speed: 1/2's
passing tests took 35.1 minutes in 48072495026 and 52.3 in 48217982331. Part is retries: in 48241280082 two failed
attempts of TextSizeUITests' size-change check took 12.7 minutes (its passing tests took 31.5), and in 48215590561
one failed attempt took 7.1. So one run's per-class times cannot set the split. Taking each class's MEDIAN over the five runs: 1/2 holds 46.1 minutes of tests and 2/2
holds 38.6 (the opener, which runs in both, counted half in each).

The largest swing is TextSizeUITests itself: 7.6, 11.3, 17.6, 9.7 and 16.6 minutes, the two highest with a failed
attempt in them. That is the test #10404 is about, and #10581 changes how it searches; if that ends the retries, 1/2
gets lighter still, which this move leaves room for.

## The call
Move KeyboardSlideUITests (median 5.6 minutes) back to 2/2: about 40.5 and 44.2 minutes of tests by the medians. 1/2
keeps the most variable class, so leaving it the lighter half gives it room for a slow TextSizeUITests run. It also
puts KeyboardSlideUITests back in the same job as RoomKeyboardUITests, where it was before #10351: when a keyboard
check fails, the script prints one shared trace and the order both keyboard classes ran in, which a split could only
ever show half of.

## Rejected
- AttachMenuUITests (median 5.7 min): gives the same split (about 40.4 and 44.3). It is not chosen because the move
  above also rejoins the two keyboard classes' shared trace; AttachMenu's move gains nothing beyond time, and the
  script records it failing once when it met a cold simulator.
- TaskPageActionsUITests (median 8.4 min): overshoots, about 37.7 and 47.0 by the medians.
- RoomOpensAtNewestUITests (median 2.3 min): too small, about 43.8 and 40.9, and 1/2 keeps the variable class.
- A third half: another hosted Mac on every run, which the UI line cannot spare.
- Raising the limit: hides the growth rather than splitting it.

## Weakest premise
Five runs' per-class medians, on runners whose speed varies by about half from run to run. TextSizeUITests
(7.6 to 17.6 min, in 1/2) is being changed by #10581, which could make it shorter or longer; if #10581 lands
and 1/2 shifts again, move a class by the same rule.

## What would change my mind
Two main runs where 2/2 goes over about 60 minutes after this lands: then the move overshot and a smaller class should
go instead.

## Verification
- ios.ui-sample-shard-9582.test.js and -8453 pass (10 tests): every named class exists, both halves together are the
  whole list, the UIKit halves are untouched.
- UI_SAMPLE_PRINT_CLASSES=1 shows KeyboardSlideUITests in 2/2 and not in 1/2.
- The job times themselves can only be read from CI runs on main, after merge.
