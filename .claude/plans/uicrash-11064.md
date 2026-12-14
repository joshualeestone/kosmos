# uicrash-11064: a UI test killed mid-test is named CRASHED, not left as a missing count (kosmos#11064)

**Finished looks like:** when an iPhone UI test starts and then has no result line, ui-sample.sh's FAIL summary says how many crashed ("75 of 76 ran, 0 failed, 1 crashed (named below)"), names each as `CRASHED <Class.test>: started, then no passed, failed or skipped line (killed mid-test; the result bundle says why, kosmos#11064)`, and puts one error on the CI run naming them. A test with any result line (passed, failed, skipped, or stopped at its time allowance), on any try, is never named.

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

In the #10478 relaunch run a test is judged by its lines there alone, so one killed there is CRASHED, not APP DID NOT LAUNCH (with a control that a second launch failure stays APP DID NOT LAUNCH).

Each of these mutations fails a test: dropping a result kind, naming a test twice, dropping the report call, dropping the relaunch reset, dropping the APP DID NOT LAUNCH exclusion.

## Reviews
1 (opus): no blocker. Warnings taken: a test killed in the relaunch run was hidden and called APP DID NOT LAUNCH (fixed, two tests); item 2's order of events (the services crashed first, at 01:46:28.98; corrected). Nits taken: an unused awk variable; the CRASHED words now say "no result line". The ten ui-sample test files pass (61), and so do the tree guards.
