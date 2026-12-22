# kosmos#11726: what a resumed MainActivity leaves running in Robolectric

## Finished means

A unit test can resume MainActivity, switch it to dark and close it, and every Compose test after it in the same
JVM still goes idle. A test pins that, and fails if the cause comes back.

## What was measured (probe classes, dropped from the branch before review)

- Resume only, close only, switch only: clean. Resume, then a configuration change (in place or a recreation), then
  close: the next Compose test sometimes fails with AppNotIdleException (4 of 6 runs of the same code at one point,
  0 of 2 at another). A plain ComponentActivity doing the same steps: clean.
- At the failure: the global snapshot has a change never applied (`Snapshot.current.hasPendingChanges()` true), the
  recomposer has no work. Compose's `AndroidUiDispatcher.Main` has `scheduledTrampolineDispatch=true`,
  `scheduledFrameDispatch=true` and one queued task (GlobalSnapshotManager's consumer), but no such message is on
  the main looper; `GlobalSnapshotManager.sent` is true, so it never sends again. The dispatcher is stuck for the JVM.
- When the first test ends, one app frame is still running on a background thread: `SignInHttp.request`, the email
  step's review-door GET to the real coordinator (15 s timeouts). When it returns, the cancelled effect resumes on the
  main dispatcher; if that lands as Robolectric resets the main looper between tests, the message is dropped.
  Network timing is why it is intermittent.

## The change

- `SignInNetwork.offForTests` (NativeSignInScreen.kt): when on, the email step does not ask for the review door; every
  other request still goes out. The
  app never sets it. `SignInNetwork.reviewDoorAsks` counts the asks made, `reviewDoorSkips` the ones the switch skipped.
- `SignInOfflineRule` (test): turns the switch on for a test and off after it.
- `MainActivityLeavesNoWorkTest`: with the rule, resume, switch to dark, close; assert the email step was reached (a
  skip was counted) and no review-door ask was made (the guard, which does not depend on the network); then a Compose test in the same class goes idle (the card's symptom, which failed only some of the time before).
- `MainActivityTestsGoOfflineTest`: every test file that names MainActivity (`MainActivity::class` or `<MainActivity>`)
  and starts an activity (buildActivity, setupActivity, ActivityScenario, launchActivity, createAndroidComposeRule), or
  draws NativeSignInScreen or BoardApp, registers the rule with `@get:Rule` (or `@JvmField @Rule`) outside a comment. Its first test pins the matches.
  `OldHandoffNonceTest` (create only, never composes) registers it too, so the check needs no lifecycle rules.

## Rejected

- A seam (an injectable review-door call on the screen) instead of a switch and counters in production code: cleaner,
  but it changes the screen's signature and every caller for a test-only need. The switch is internal and off by
  default.
- A JVM-wide network block or an instant fake: the coroutine still resumes from another thread, so the race only
  narrows.
- Reaching into Compose internals to un-stick the dispatcher between tests.
- The switch on by default under Robolectric: no test file would need the rule, but the app would check for its own
  test environment, and a test that wants the real ask would have to know to turn it off. An opt-in rule with a
  source check that fails a file without it keeps the app unaware of tests.
- Making the request cancellable (disconnect on cancel): worth doing for the app, but the resume after cancel still
  races the looper reset, so it does not fix the tests. Filed as #11731.

## Weakest premise

That the review door is the only app work a started MainActivity leaves behind. It is the only one measured (signed
out, no push token). The checks cover that request only: a new kind of leftover work would show as the intermittent
AppNotIdleException in b_ or later tests, not as a reliable failure. An earlier version checked every thread for any
app code; review showed it could flag another class's pooled threads, so it was narrowed to sign-in code, and then removed: a snapshot of threads adds nothing the ask count does not
check, and can be fooled by timing either way. The source check is textual: a test that starts MainActivity through a
helper in another file, or with a class held in a variable, is not seen.

## Measured

- First version (the switch and a thread check only): the new test 3 of 3 pass; control (switch never on) 2 of 2 runs
  fail both tests, the first naming `SignInHttp.request`, the second AppNotIdleException.
- Full `:app:testDebugUnitTest --rerun` on that version: 1180 tests, 0 failures, 103 result files.
- Iteration 1 version: both new classes pass. Control, rule's switch left off: the ask count fails (expected 0, was 1),
  which no longer depends on network timing. Control, rule removed from the guard file: the source check names
  MainActivityLeavesNoWorkTest.kt.

- After review (the switch, both counters, the rule and the source check): full `:app:testDebugUnitTest --rerun`,
  1182 tests, 0 failures, 104 result files, all written by that run.

Rerun: from `android/`, `./gradlew :app:testDebugUnitTest --rerun --tests 'io.kosmos.app.MainActivityLeavesNoWorkTest'
--tests 'io.kosmos.app.MainActivityTestsGoOfflineTest'`; for a control, make `SignInOfflineRule.before()` set the switch
false (the ask count fails). The whole suite: `./gradlew :app:testDebugUnitTest --rerun`.

## Follow-up

#11719's NightBarsTest can go back to `setup()` with `SignInNetwork.offForTests` on, once both are merged.
