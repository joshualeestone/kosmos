# a11yflake-9726: two A11yScroll UI test flakes (kosmos#9726)

## What failed (CI, branch settingshots-9832-9577, each passed on retry)
1. testWithoutTheFixAnAnimatedScrollIsHeldAtTheEnd (control, fix off): pins 0, moved 408, short 517, run 52365163733.
2. testTheStallGraceAloneKeepsAStalledScroll (window by the clock): moved 163, pins 1, graced true, run 52402562309; the test asked moved > 300.

## Cause, as read from ChatList.sampleA11yScroll and pin()
The sample counts pins only while CACurrentMediaTime() < debugPinsUntil (ask + watch) and reports at watch + 0.1.
- Failure 2: the test already allows one pin before the late lapse check. On a slow runner that check runs later, so the
  one allowed pin lands later and fewer of the scripted steps follow it. moved > 300 measured runner speed, not the claim.
- Failure 1: the label read pins 0, moved 408, dragged false, at end false. dragged false means scrolled() had already run
  with byPerson true and set atEnd false; moved 408 means no pin ran at all (a pin during the animation leaves it where it
  began). So on that stalled run the animation's last frame and its end came in one main-thread turn, before any layout,
  and laidOut never ran while atEnd held. (My first reading, that the pin was late, was wrong: reviews 2 and 4.)

## Change
- pin() records debugLastPinMs (ms after debugDragT0, the same base as the event log's @ms), reported as "lastpin <ms|none>"
  before "events", so readers of words.last and after(...) are unchanged.
- pin() records whether it moved the list after the stall grace, until the report ("pinaftergrace <bool>"). The stall-grace
  test asserts that instead of a runner-speed distance: pinaftergrace false, moved > 40 (endSlack: the reader left the
  end), not at the end. Comparing lastpin with grace@
  (review 3) could tie at a whole millisecond, and needed grace@ in a log that can fill; the flag has neither problem.
- "animated" and "stepped", fix on and fix off alike, lay the list out after each move that is not the list's own (DEBUG,
  sample only), as a device does on every frame, so the pre-fix laidOut pins on the first move whatever the frame timing,
  and each control runs under the same timing as the check it arms (review 5). On the fix-on arms the window opens before
  that layout, so they still read pins 0. The stalled modes are left as they were: a layout on every move before the late
  check would add pre-grace pins to the grace test. The fix-off control arms (KOSMOS_SAMPLE_NOPERSONSCROLL=1) except
  "still" also keep counting and delay the report until the first pin, up to
  watch + 5.1 s, and count pins from the ask until the report is sent (CI's failing label read dragged false, at end
  false: the scroll's end was reported before the report, so on that 48.9 s run the frames, and the pins a frame's layout
  makes while atEnd holds, most likely ran in a stall after the 1.5 s count window). The two
  fix-off pin controls also assert below > 0 (the farthest a move not the list's own got from the end, read at that move,
  so a chat that grew before the first step does not hide it; review 7), so a pin from a growing chat with no scroll cannot pass them. Fix-on arms keep their 1.5 to 4 s window, so their pins 0 asserts are not widened. "still" reads dragged,
  not pins, so it does not wait. The report wait in the test goes from 20 s to 30 s to cover the longer control arm.

## Rejected
- Not setting dragged at the ask for the animated control (review 2): then scrolled() pins at the animation's end, a
  different defect from the one the slice fixed (laidOut pinning every frame of a person's fingerless scroll).
- Longer windows for every arm: widens the fix-on pins 0 asserts, which could then catch a late pin that is not the defect.
- Lowering 300 to a smaller distance: still a runner-speed measurement.

## Weakest premise
That the forced layout reaches laidOut's pin on the first move in the fix-off arms (no window, atEnd still true, not
tracking). If a control still reads pins 0, lastpin none and the events log say where it stopped. A smaller residual in
the grace test: if its one allowed pre-grace pin lands so late that under 40 pt of steps follow it, the lapse pins after
the grace and the test fails; atEnd false had the same sensitivity before this change. Likewise, after the grace atEnd holds for the
first one or two 15 pt steps; with the window read by the clock, a hiccup over 0.3 s between them lets a layout pin, and
pinaftergrace reads true (moved > 300 failed there too). Both are carried on the follow-up card.

## Verification
Swift builds and runs only on CI (no simulator on the fleet Mac). The PR needs the ui-ready label; read the uikit list
shard log to confirm A11yScrollUITests ran and print its UI-NOTE lines. ui-sample.sh cuts a UI-NOTE line at 200
characters, so lastpin and pinaftergrace show in failure messages (cut at 2000), not in a passing run's notes.
The fix-off controls' wait also holds until the scroll has moved the list up (review 6), so a pin from a growing chat
alone does not end it before the scroll runs.
