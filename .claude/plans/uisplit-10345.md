# uisplit-10345: even the iPhone UI test halves again (kosmos#10345)

**Finished looks like:** "ui tests (sample board) 2/2" ends well inside its 75-minute limit on the pull request's own
run and on main, with both halves near 48 minutes of tests; the limit is unchanged.

**Measured (per class, from the "Test Case ... passed (N seconds)" lines):**
- 2/2 of run 47763414104 (branch iosmin-9932, 12-07; job 146468060803, 72 min): 65.6 minutes of tests in 26
  classes, no retries.
- 1/2 of the same run (job 146468060374, 40 min): 32.1 minutes in 15 classes, no retries. (An earlier draft used job
  145712656428 here, which is a different run: 31.1.)
- 2/2 on main, 12-03 (job 144637966951, 35 min): 30.6 minutes in 19 classes. Most of the growth since is classes
  added to 2/2 (TextSizeUITests 9.9 min, RoomQuickSendsUITests 8.3, DiagnosticSwitchUITests 2.8, HeldQuestionUITests
  1.6, RoomSlowArrivalUITests 1.5), plus classes already there running longer (KeyboardSlideUITests 5.9 to 7.5).

**Change:** KeyboardSlideUITests (7.5 min) and TextSizeUITests (9.9 min) join `lazyfirst` in ios/tools/ui-sample.sh,
so 1/2 holds about 49.5 minutes and 2/2 about 48.2 on that run's times. The opener still starts both halves.

**Rejected:** raising the limit (Splinter's brief: do not); moving RoomQuickSendsUITests (8.3 min, includes three
#9644 probe tests whose future is #9644's owner's call, so its time may drop); a third half (a sixth hosted Mac job
per run on a pool of five).

**Weakest premise:** one run's per-class times. Class times vary run to run (the 12-07 classes ran 30 to 50 percent
longer than the same classes on 12-03), so the halves may come out a few minutes apart. The pull request's own two
jobs are the measurement.

**Open pull requests that also edit ui-sample.sh (PigeonPete's list of 05:51 12-07, each diff read by me):**
- #10317 drops ChatTallOpenUITests (6.6 min on 12-07) from the lazy list, so 2/2 loses that much more when it lands.
- #10053 (FilesSortUITests) and #10047 (PasteFileUITests) add a class to 2/2; their minutes are not measured yet.
- #10174 adds AgentActionsUITests to lazyfirst, on the same line as this change: whichever lands second rebases one
  line by hand.
- #10126 (DesignShotsUITests, only with UI_SAMPLE_SHOTS), #9983 (RoomListUITests, the UIKit list), #10062 and #9822
  (comments only) do not change the lazy halves.
Net: still about even. If #10317 lands first, 2/2 is about 7 minutes lighter than 1/2, well inside the limit either way.

**After the open pull requests land (Splinter 05:52: even AFTER, not today).** Minutes from each pull request's own
iPhone run: FilesSortUITests 4.0 (#10053, job 146286985494), PasteFileUITests 0.9 (#10047, job 146280382578),
AgentActionsUITests 0.8 (#10174, job 146545060640); ChatTallOpenUITests leaves 2/2 (6.6, #10317). With this move and
all four: 1/2 about 50.3, 2/2 about 46.5. Without this move: 32.9 and 63.9. Moving TextSizeUITests alone: 42.8 and
54.0. So the two classes stay.

**Merge order, decided:** this merges FIRST, not last. Rejected: last (Splinter's default), because until it lands every
iPhone run's 2/2 sits at 66 to 76 minutes and can be cut, and the four that add or remove 2/2 classes change it by
only about 2 minutes net. Only #10174 touches the same line (a one-line rebase). Re-measured on the first main run
after all of them land; a class moves again if a half passes 55 minutes. What would change it: one of the four turning
out much longer on main than on its own run.
