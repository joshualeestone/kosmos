# uicrash-11064: a UI test killed mid-test is named CRASHED, not left as a missing count (kosmos#11064)

**Finished looks like:** when an iPhone UI test starts and then has no result line, ui-sample.sh's FAIL summary says how many crashed ("75 of 76 ran, 0 failed, 1 crashed (named below)"), names each as `CRASHED <Class.test>: started, then no result line (killed mid-test; the result bundle says why, kosmos#11064)`, and puts one error on the CI run naming them. A test is judged by its LAST try: a kill followed by a passing retry is a pass, named KILLED ONCE (on a green run too, with a CI warning, as a failed-then-passed test is FLAKY); a kill after an earlier failed try (xcodebuild's retry or the #10478 relaunch run) is a crash, counted in "failed" too, and never called APP DID NOT LAUNCH. A result is passed, failed, skipped, or stopped at its time allowance.

## Item 2, measured from the result bundle of run 49174149491 (job 2/2)
- The test was killed about 8 seconds in, not at its 7-minute allowance (420 s).
- First, at 01:46:28.98 (the crash reports' capture time; 01:48 is only when the files were written), two simulator services crashed: SimRenderServer (SIGSEGV) and CoreSimulatorBridge (SIGTRAP).
- 0.26 seconds later, at 01:46:29, xcodebuild "lost connection to daemon", and the app and the test runner both got signal 15 in the same moment.
- The simulator's own syslogd logged "restarted" at 01:46:58.
- **So the simulator broke and restarted under the test.** Neither the test nor Kosmos code caused it.
- **Weakest premise:** what made the simulator restart is not in the bundle. The runner was slow throughout (two FLAKY in the same job).
- **What would change this:** a second crash with no simulator restart in its bundle.

## The change
ios/tools/ui-sample.sh: a delimited block (# kosmos#11064 START/END) computes `crashed` from the log and defines `crashed_report`. The FAIL summary line counts them. The report runs after the APP DID NOT LAUNCH lines, outside the piece the #10478 test lifts.

## Tests
ios.ui-sample-crashed-11064.test.js lifts the block and runs it over written logs:
- the run's own lines name the crashed test;
- control: each result kind, on either try, is not named, and a crash on the first try that passed on the retry is a pass;
- two crashed are each named once, in order, with the CI error;
- the FAIL line and the report call.

A test killed on its retry after a failed try is named, in a normal run and in the #10478 relaunch run (where it is CRASHED, not APP DID NOT LAUNCH; control: a second launch failure stays APP DID NOT LAUNCH).

Each of these mutations fails a test: dropping a result kind, naming a test twice, dropping the report call, not resetting a test on each start, dropping the APP DID NOT LAUNCH exclusion, not tracking a killed try, not calling the KILLED ONCE report on a green run.

## Reviews
1 (opus): no blocker. Warnings taken: a test killed in the relaunch run was hidden and called APP DID NOT LAUNCH (fixed, two tests); item 2's order of events (the services crashed first, at 01:46:28.98; corrected). Nits taken: an unused awk variable; the CRASHED words now say "no result line". The ten ui-sample test files pass (61), and so do the tree guards.
2 (sonnet, whole branch): no blocker. Warning taken: a kill on the retry inside the relaunch run was missed and could read as APP DID NOT LAUNCH. Every test is now judged by its last try (simpler than the relaunch-only rule; two tests). Nits taken: the comment and the plan now say "no result line" and that a crashed test counts in "failed" too.
3 (opus, whole branch): no blocker. Warning taken: a kill followed by a passing retry was silent on a green run; it is now named KILLED ONCE with a CI warning (one test, and the control updated). Nit taken: the comment now says only a kill after a failed try counts in "failed". Nit declined: the #10478 relaunch decision runs before crashed exists, so a launch timeout then a kill on the retry is still relaunched (harmless: its first failure was a launch timeout, and the relaunch run's result is what is reported).
