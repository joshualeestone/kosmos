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

- `SignInNetwork.offForTests` (NativeSignInScreen.kt): when on, the email step does not ask for the review door. The
  app never sets it. The screen's other requests wait for a tap, a company's page coming back, or a later step.
- `MainActivityLeavesNoWorkTest`: resume, switch to dark, close, then assert no thread is running app code; then a
  Compose test in the same class goes idle.

## Rejected

- A JVM-wide network block or an instant fake: the coroutine still resumes from another thread, so the race only
  narrows.
- Reaching into Compose internals to un-stick the dispatcher between tests.
- Making the request cancellable (disconnect on cancel): worth doing for the app, but the resume after cancel still
  races the looper reset, so it does not fix the tests. Not in this change.

## Weakest premise

That the review door is the only app work a started MainActivity leaves behind. It is the only one measured (signed
out, no push token). The guard test checks for any app code still running, not only this request, so a new one shows.

## Measured

- Fix: the new test 3 of 3 pass. Control (switch never turned on): 2 of 2 runs fail both tests, the first naming
  `SignInHttp.request`, the second AppNotIdleException.
- Full `:app:testDebugUnitTest --rerun` with the new test in it: 1180 tests, 0 failures, 103 result files.

## Follow-up

#11719's NightBarsTest can go back to `setup()` with `SignInNetwork.offForTests` on, once both are merged.
