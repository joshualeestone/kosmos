# stallstart-9726: the a11y scroll sample reports why a scroll did not run (kosmos#9726)

## Finding
On one CI job, `A11yScrollUITests.testRecordOnlyWithoutTheStallGraceAnAnimatedStalledScroll` failed twice with
`pins 0, at end true, moved 0, window false, dragged false, short 0`. The scroll never ran.

## A diagnosis I made and withdrew (review round 1)
My first reading was this: the harness's fixed 0.08 s stall came before the animation's first frame, so the first move
came more than personScrollAsk (0.5 s) after the ask and no window opened.

That cannot produce "pins 0". pin() counts every time it moves the list back while the sample is watched. Any move up
that was then held at the end would read pins 1 or more, which is what the without-the-fix control relies on. So the
list never left the end at all.

## What fits "pins 0, moved 0, short 0" (unproven)
- The scroll had nowhere to go: its target equalled y0, because the list had no height yet or was already at the top.
- The scroll was asked of a list that was not on screen, for example a list made again during a slow launch (each
  iteration took about 25 s), with sampleA11yDone being static.

## Change
The sample's report now also carries y0, target, height, content and onscreen, read as the scroll is asked for. The
next sighting then names its cause. The fields come before "newest shown" and "from the end", which stay last
(A11yScrollUITests asserts the last word, and UIKitListArm reads "newest shown true"). The test looks words up by key,
and none of the new keys matches an existing one. No behaviour changes; DEBUG sample code only.

## Weakest premise
That one more sighting will come. If it never fails again, this card closes on the instrumented code with the cause
unknown, and the report says so.
