# kosmos#10582: rebalance the iPhone "ui tests (sample board)" halves

## Finished looks like
Both halves of the lazy-arm UI tests run at or under about 60 minutes, well inside their 75-minute job limit, in
three main runs in a row, read from the job start and end times.

## The defect
#10351 (kosmos#10345) moved KeyboardSlideUITests and TextSizeUITests into 1/2 to unload 2/2. Five main runs since
(48072495026, 48094331669, 48215590561, 48217982331, 48241280082), job time from each job's start and end:
1/2 took 37.3, 66.0, 61.0, 60.4 and 47.6 minutes; 2/2 took 52.8, 47.5, 44.8, 45.4 and 47.4.

Test time, summed from each test case's own seconds in the job logs, swings as much: the same 81 cases in 1/2 held
35.1, 44.2 and 52.3 minutes in three of those runs. So a runner's speed moves both halves, and one run's per-class
times cannot set the split. Taking each class's MEDIAN over the five runs: 1/2 holds 46.1 minutes of tests and 2/2
holds 38.6 (the opener, which runs in both, counted half in each).

The largest swing is TextSizeUITests itself: 7.6, 11.3, 17.6, 9.7 and 16.6 minutes. That is the test #10404 is about
(it flings past the message it looks for and searches back), and #10581 changes how it searches.

## The call
Move KeyboardSlideUITests (median 5.6 minutes) back to 2/2: about 40.5 and 44.2 minutes of tests by the medians. 1/2
keeps the most variable class, so leaving it the lighter half gives it room for a slow TextSizeUITests run.

## Rejected
- AttachMenuUITests (6.5 min): the script's note records it failing when it was a half's first class and met the
  simulator's cold start. It is not first in either half today, but it has that history and KeyboardSlideUITests,
  which ran in 2/2 until #10351, has none.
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
