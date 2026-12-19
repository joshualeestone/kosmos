# launchhang2-11514: the round 8 leftovers of the kosmos#10478 launchhang slice

Card: kosmos#11514. Base: main after PR 11515 (c39eb8c9af). Files: ios/tools/ui-sample.sh and ios.ui-sample-relaunch-10478.test.js only.

1. After a relaunch (review 4: with or without a result.xcresult of its own; review 6: with or without an allowance stop), launch_only reads the log after the relaunch mark try by try: a try that failed ("failed", or stopped at its allowance) must carry an error line or the allowance line, else the test is a real red. (Review 1: totals let a stopped try, which has a line but no "failed", cover a crash beside it.) relaunch_mark moves above the functions (the summary's test harness takes only the functions).
2. The bundle program finds a test's tries anywhere below it (an Xcode that puts them under "Test Case Run" nodes), and holds a message outside every try, on the test or a node between, to the same rule as one on the test. A node between that failed with no try below it is a real red (review 2).
3. The die handler skips a die caught in an eval ($^S), so "any unexpected error" means exactly that.
4. xcresulttool runs under with_limit (UI_SAMPLE_XCRESULT_LIMIT, 60 s): a background run and a watchdog, so the tests' fake xcrun (a shell function) still runs; running out is false, the safe answer.

Each item has a test with a control that fails without the change; the mutants that showed it are listed in the PR body. Review 5: a read that ended on a signal is remembered for the rest of the run (xcresult_gave_up), and the failed-node rule of item 2 applies only where tries were found.
