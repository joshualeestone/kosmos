# uisplit-9582: the sample-board UI tests in two halves, by time (kosmos#9582)

**Done means:** the iOS "ui tests (sample board)" checks run as two jobs, each well inside its 75-minute limit, every
class run exactly once across them, so a passing run is no longer cancelled by the limit.

**Measured (read-only, on #9582):** eight finished jobs, per test case. 30 classes, 98 cases, 59.9 minutes of checks at
the median plus about 5 of setup; runs took 46 to 76 minutes, and one of main's passing runs was cancelled at 75.

**Decided:** split, by measured time, the way #8453 split the UIKit arm: ui-sample.sh --shard works on the lazy arm too,
1/2 is a named list (lazyfirst), every other class is 2/2. ios.yml runs both halves (fail-fast off, result bundles
apart). ui-flaky-count.sh defaults to the 1/2 job, a name that exists after the split.

**Rejected:** trimming (the largest class is 10.5 minutes; even half of it off leaves the one job near the limit, and
each trim is a test change); raising the limit (moves the line; a hang shows later, #9346).

**Cost:** a second hosted Mac for about 35 minutes per run, about 5 more Mac-minutes in all; both halves end about half
an hour sooner.

**Weakest premise:** tonight's per-class times. In-sample, the heavier half is 21.1 to 35.4 minutes of checks across
the eight runs. A half near 50 minutes on CI means moving one class across.

**Checks:** ios.ui-sample-shard-8453 and the new -9582 (the halves are the whole list for both arms, lazyfirst names only
real classes, the workflow runs both halves), ios.uibuild-8993, the tmpscope guard: 18 of 18. Control: on main's script
and workflow, three of the five new tests go red.
