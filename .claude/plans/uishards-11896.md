# uishards-11896: the iPhone sample-board UI jobs in three parts each

Card: kosmos#11896. Branch: uishards-11896.

## Problem

`ios.yml` runs the sample-board UI tests in two jobs ("ui tests (sample board)" and "uikit list (sample board)"),
each in two halves. On three green runs on 12-27 (52081048141, 52089580551, 52094059113):

| job | wall time | test time (sum of the log's per-test seconds) |
|---|---|---|
| ui tests 1/2 | 58 to 60 min | 49.9 to 52.5 |
| ui tests 2/2 | 63 to 69 min | 56.4 to 62.6 |
| uikit list 1/2 | 65 to 74 min | 55.2 to 60.1 |
| uikit list 2/2 | 36 to 48 min | 30.3 to 40.3 |

The limit is 75. Plain 2/2 passed it on PR #11895 when four classes were added. A job stopped at its limit is
cancelled, its result bundle never uploaded.

## Decision

Three parts per arm (1/3, 2/3, 3/3), split by each class's median test time over those three runs.

- UIKit: 1/3 = DesignShots + Marketplace (the shots part) + ChatSearch, ChatDrag, StopAdding (about 26 min);
  2/3 = RoomList and the Earlier* classes, GoToRow, TenSends (about 32); 3/3 = the rest (about 31).
  Setup adds about 10 per job, so about 36 to 42 min a job, under two thirds of 75.
- Plain: a longest-first greedy split, about 34.3 / 34.3 / 34.2 min of tests (opener left out); the opener
  (AIPoliciesUITests) runs first in every part, as it did in both halves. Plus the opener's 2 and about 8 of setup,
  about 44 a job.
- 1/3 and 2/3 are named lists (`uikit1`, `uikit2`, `lazy1`, `lazy2`); 3/3 is every class named in neither, so the parts
  are always the whole list and a new class lands in 3/3 by default.
- The shots part is the matrix's first job, so the `design-shots-<run>-<attempt>-0` artifact keeps its name.
- `--shard` takes only 1/3, 2/3, 3/3; the old 1/2 and 2/2 are refused, so a workflow left on halves fails loudly.
- route gets `ui3_runner`, `uikit3_runner` and the tokens `ui-3`, `uikit-3` (kosmos#11018's per-part routing).
- `ui-flaky-count.sh` all-ui reads both the parts' names and the halves' (runs before this change); its default job is
  "ui tests (sample board) 1/3".

## Rejected

- **Rebalance the halves only** (the card's cheapest part): about 47 and 55 min of tests per arm, plus setup about 57 and
  63 min, 76 to 84% of the limit. Does not meet the card's "about two thirds".
- **Four plain parts**: about 37 min a job, more room, but a fourth hosted Mac and its setup minutes on every run,
  while three already meet the target. The hosted Macs are five, and the UI shards were 81% of hosted-Mac minutes
  (#11018).
- **A greedy split computed at run time from a times file**: self-balancing, but the assignment changes whenever a
  time is updated, the shots part has to be pinned anyway, and the existing convention (named lists with guards) is
  readable.
- **Lowering the limits**: out of scope until the parts have run (the card says the uikit limit can return from 90 to
  75 by reverting heldshots-11466's commit, which is not merged).

## Weakest premise

The medians come from three runs only, and the setup cost per job (8 to 10 min) is inferred from wall time minus
test time. A runner that is slow on one day moves every number. The cost side is also inferred: two more hosted-Mac
jobs per iPhone run (about 18 more setup minutes, about 8% of the run's Mac minutes). With five hosted Macs and six UI
parts, one part waits for another even on an idle pool, so a single run can take longer to go green than its slowest
half did (about 74 minutes). Kept anyway: the pool is shared across runs and is usually the bottleneck (median waits of
73 to 123 minutes in #11018), so total Mac minutes matter more than one run's parallelism, and no part nears its limit.
The lever if it shows: route one part (`ui-3`) to the self-hosted Mac, a repo-variable change left for after the cut.
The variable names only `build` today (read 12-27), so moving the old `ui-2`/`uikit-2` tokens to thirds moves nothing.

## What would change my mind

- Any part above about 50 minutes on a green run: move a class, or go to four plain parts.
- Hosted-Mac waits growing noticeably after the change (route's log and the run's queue times): go back to halves on the
  arm with more room, or route a part to the self-hosted Mac (#11018).

## Files

- `ios/tools/ui-sample.sh`: `--shard 1/3|2/3|3/3`, the four lists, the part rule.
- `.github/workflows/ios.yml`: both matrices, runs-on per part, route outputs and tokens, comments.
- `ios/tools/ui-flaky-count.sh`: default job name, all-ui pattern.
- `ios/KosmosUITests/DesignShotsUITests.swift`: the job named in its comment.
- Guards: `ios.ui-sample-shard-8453.test.js`, `ios.ui-sample-shard-9582.test.js`, `ios.ui-classes-on-ci-9815.test.js`,
  `tools/test-ci-ios-route-8993.sh`, `tools/test-ui-flaky-count-10311.sh`.

## Validation (focused)

- The five guards above, every `*.test.js` naming ios.yml, ui-sample, ui-flaky-count or DesignShotsUITests, and the
  meta sweep (every test that lists and reads files): 8564 tests, 0 failed, 163 skipped.
- Every shell test that reads these files (9): all passed.
- Controls: the old all-ui pattern makes test-ui-flaky-count-10311's all-ui case fail; the route test's new mutants
  (third part taking the second's runner, ui back in halves) and a control without the `ui3_runner` output line each
  turn red.
- The PR's own iOS run is the measurement: a new iOS PR tests the UI on its first run, so all six parts report times.

## Merge order

Angel's #11895 edits the same lists (adds four plain classes, DesignShots count 27). Rebase onto it after it lands and
place its classes by their measured times (1.1 to 1.6 min each; WakeHello not yet measured, so 3/3 by default).

Done 12-27 10:09 CST, rebased onto 18307d1d9a (#11895 merged): ReplyOptionsUITests (1.1) in `lazy1`, SqueezedChatUITests
(1.2) in `lazy2`, TaskHoldEventUITests (1.6) and WakeHelloUITests (unmeasured) left to 3/3: about 35, 35.5 and 37
minutes of tests. UIKit 1/3 carries DesignShots' three new methods (about 3 min, so about 39; Angel measured that half
at 66 minutes of tests with them, before the split). Their class notes lose the "in 1/2 (lazyfirst)" claims. Next in
the iPhone line: Kitty's #11889, then PigeonPete's stack, which put new classes in the thirds' lists by this table.

First run in thirds (PR #11897, run 52135767903), minutes of tests summed from the job logs: plain 36.0 / 39.2 (two
failed tries of the known AgentActions flake included, #11890) / 39.7; UIKit 24.5 / 35.5 / 38.9, against the medians'
26 / 32 / 31. The medians came from the halves' runs, and a class's time moves with what ran before it, so the first
run is the measurement. KeyboardSlideUITests (5.9) moved from uikit 3/3 and TenSendsUITests (1.7) from 2/3 into 1/3:
about 32 / 34 / 33 by that run. uikit 2/3 waited 34 minutes for a hosted Mac (the six-on-five cost, accepted).
