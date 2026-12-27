# flakykeep-11890: keep a green run's result bundle when a check was FLAKY

Card: kosmos#11890. Three iPhone UI checks failed their first try and passed the retry in green run 52071192341, and the
card asks for their failure screenshots. That run uploaded no result bundle: ios.yml keeps one only from a job that ends
red, and ui-sample.sh copies it only on a red run. So no FLAKY check on a green run can ever be looked at.

Finished looks like: a green iOS UI job with a FLAKY check uploads that run's result bundle (first try's failure and
its screenshot inside), so the next run that repeats one of the three gives a screenshot to read.

Change:
- ui-sample.sh: flaky_keep, called on the green path after flaky_report, copies each result bundle to
  <UI_SAMPLE_FAILED_RESULT minus .xcresult>-flaky-<bundle name>. Never changes the verdict.
- ios.yml (both UI jobs) and ios-oldest.yml: an upload step on success() for <prefix>-flaky-*, continue-on-error,
  if-no-files-found: ignore, 7 days.
- tools/test-ui-flaky-keep-11890.sh: lifts flaky_keep and checks it; its control (main's script) fails.

Rejected: widening the waits in the three tests now. Nobody has seen what the screen drew, and a longer wait would hide a
real bug the same way the retry does. Weakest premise: storage, since every flaky green run now uploads a bundle (the red
upload already does the same per red run).
