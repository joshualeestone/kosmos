# uiwarm-10739: the app is opened once before the iPhone UI checks (kosmos#10739)

## What the three sightings say

The card names one flaky test. Its three logs show three different failures, none about message actions: a launch that timed
out, a background assertion that timed out, and the app's own report that never came. In each the test was the first one
its half ran. The rest of the half launched the same app and, all but one test, passed first time.

So the cause is position: the first test of `uikit list (sample board) 2/2` meets a simulator booted minutes before. The
lazy list's halves have a one-test opener for this (#9582). The UIKit halves do not. #10478 replaces the simulator after
the run, but only for a launch timeout, so two of these three shapes pass it by.

## Done looks like

- Before the checks, `ios/tools/ui-sample.sh` opens the app once in a run of its own, with its own log and result.
- If the app did not open, the simulator is replaced, once, before any check has run.
- The warm-up never changes a job's verdict, its counts or the tally.
- The log says when the warm-up starts, whether the simulator was cold and how long it took, so the cost can be read from
  any job.
- If no new simulator can be made, the checks run on the first one.

## Decisions

- **A run of its own, not a first test in the same run.** In the same run a warm-up that hangs or fails would turn
  xcodebuild's exit red, and the count per class would have to know about it.
- **An existing test, not a new one.** `AIPoliciesUITests` is one test and already the lazy opener. A new test needs the
  Xcode project and would be one more thing to keep.
- **Cold, not failed.** A failed check inside that test says nothing about the simulator.
- **Only on a shared build.** Without one (a run by hand, or CI's fallback) the warm-up would build the app too, and a failed
  build would read as a cold simulator.
- **A 10 minute limit on replacing.** 5 minutes of the job before the script, 10, 2 for a simulator and two tries of 4 is 25 of
  75, which leaves 50 for a half.
- **Only the UIKit list.** The lazy halves already open with a one-test class, so a warm-up there pays for the same launch
  twice, and those jobs run closer to the limit. All three sightings are on the UIKit list.
- **90 s, not 30, for the app's own report** in A11yActionsUITests: the third sighting was an app that opened late.

## Weakest premise

That one launch is enough to warm a hosted Mac's simulator. In the logs, the test after the failing one passed, after one
to three failed launches, which fits but was not measured on its own. The first CI run prints the number.

## Not checked here

#9811's second try leaves the warm-up's time out of its 10 minutes, so a slow warm-up does not take it away. #10478's
45 minutes count it: that limit is there to keep the job inside its 75.

No simulator runs on this Mac by standing rule. The shell is tested with a scripted xcodebuild; the real thing is seen on CI.
