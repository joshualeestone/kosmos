---
pre_challenge: true
method: challenge-loop
branch: eventpark-10959
diff_hash: 9f8d00e20db96c63182a15347698c1c1d676bad7e59f5ce59a2800be1f49e006
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T13:51:28Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Branch:** eventpark-10959 (kosmos#10959). engine/projectview.js activityOf: a project whose open tasks all wait on outside events is NOT parked; it keeps the 14-day quiet notice, counted from the hold (placing a hold is task activity), and carries eventWait, so its members read "no update expected" rather than late. Tests in projectview.activity-8996 and projectview.resting-9497.

**Validation:** pre-PR validation through the heavy queue, PASSED (86 test files and the gates, 818 pass, 0 fail), on main after #10965 merged. Tree guards: 1997 pass. Mutations (earlier rounds, from a saved copy): removing the event line, flipping the every-check and dropping the paused guard each fail one test.

#### Iteration 1 (opus, blind)
- WARNING taken: the first call (an event hold parks the project) rested on a false premise; reversed: not parked, quiet notice from the hold.

#### Iteration 2 (sonnet, blind, whole branch)
- WARNING taken: restingWhy read the project's activity too; eventWait keeps members resting.

#### Iteration 3 (opus, blind, whole branch)
- No blocker, no warning. NITs taken: mixed waits and a paused project pinned by tests.

#### Iteration 4 (opus, blind, whole branch, after the rebase onto main): converged
- No blocker, no warning. The fields read are what main's #10951 code produces. NITs taken: activityOf's comment, plan lines.
