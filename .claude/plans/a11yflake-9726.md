# a11yflake-9726: two A11yScroll UI test flakes (kosmos#9726)

## What failed (CI, branch settingshots-9832-9577, each passed on retry)
1. testWithoutTheFixAnAnimatedScrollIsHeldAtTheEnd (control, fix off): pins 0, moved 408, short 517, run 52365163733.
2. testTheStallGraceAloneKeepsAStalledScroll (window by the clock): moved 163, pins 1, graced true, run 52402562309; the test asked moved > 300.

## Cause, as read from ChatList.sampleA11yScroll and pin()
The sample counts pins only while CACurrentMediaTime() < debugPinsUntil (ask + watch) and reports at watch + 0.1.
- Failure 2: the test already allows one pin before the late lapse check. On a slow runner that check runs later, so the
  one allowed pin lands later and fewer of the scripted steps follow it. moved > 300 measured runner speed, not the claim.
- Failure 1: the defect's pin most likely landed after the 1.5 s count window on a slow runner.

## Change
- pin() records debugLastPinMs (ms after debugDragT0, the same base as the event log's @ms), reported as "lastpin <ms|none>"
  before "events", so readers of words.last and after(...) are unchanged.
- pin() records whether it moved the list after the stall grace, until the report ("pinaftergrace <bool>"). The stall-grace
  test asserts that instead of a distance: pinaftergrace false, moved > 0, not at the end. Comparing lastpin with grace@
  (review 3) could tie at a whole millisecond, and needed grace@ in a log that can fill; the flag has neither problem.
- Control arms (KOSMOS_SAMPLE_NOPERSONSCROLL=1) except "still" keep counting and delay the report until the first pin, up to
  watch + 5.1 s, and count pins from the ask until the report is sent (CI's failing label read dragged false, at end
  false: the scroll's end was reported before the report, so on that 48.9 s run the frames, and the pins a frame's layout
  makes while atEnd holds, most likely ran in a stall after the 1.5 s count window). The two
  fix-off pin controls also assert up > 0, so a pin from a growing chat with no scroll cannot pass them. Fix-on arms keep their 1.5 to 4 s window, so their pins 0 asserts are not widened. "still" reads dragged,
  not pins, so it does not wait. The report wait in the test goes from 20 s to 30 s to cover the longer control arm.

## Rejected
- Not setting dragged at the ask for the animated control (review 2): then scrolled() pins at the animation's end, a
  different defect from the one the slice fixed (laidOut pinning every frame of a person's fingerless scroll).
- Longer windows for every arm: widens the fix-on pins 0 asserts, which could then catch a late pin that is not the defect.
- Lowering 300 to a smaller distance: still a runner-speed measurement.

## Weakest premise
That failure 1's pin was late, not absent. If a control still reads pins 0 after waiting 5 s more, the report's lastpin
none says so and the cause is elsewhere.

## Verification
Swift builds and runs only on CI (no simulator on the fleet Mac). The PR needs the ui-ready label; read the uikit list
shard log to confirm A11yScrollUITests ran and print its UI-NOTE lines.
