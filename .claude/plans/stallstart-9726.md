# stallstart-9726: the a11y scroll sample reports why a scroll did not run (kosmos#9726)

## Finding
On one CI job, `A11yScrollUITests.testRecordOnlyWithoutTheStallGraceAnAnimatedStalledScroll` failed twice with
`pins 0, at end true, moved 0, window false, dragged false, short 0`. The scroll never ran.

## A diagnosis I made and withdrew (review round 1)
My first reading was this: the harness's fixed 0.08 s stall came before the animation's first frame, so the first move
came more than personScrollAsk (0.5 s) after the ask and no window opened.

That does not fit "pins 0": a move up held at the end by pin() would count. But pin() counts only its own writes
(review round 2), so "pins 0, moved 0" still allows a move up that something else undid: a layout, an anchoring, or a
cancelled animation. The report alone cannot say which.

## What fits "pins 0, moved 0, short 0" (unproven)
- The scroll had nowhere to go: its target equalled y0, because the list had no height yet or was already at the top.
- The scroll was asked of a list that was not on screen, for example a list made again during a slow launch (each
  iteration took about 25 s), with sampleA11yDone being static.
- The scroll moved and another writer put it back, perhaps because the ask came while the content was still being
  sized.

## Change
The sample's report now also carries:
- y0, target, height, content and onscreen, read as the scroll is asked for;
- moves (scrollViewDidScroll calls while watched, the list's own included), up (the highest point reached above y0)
  content2 (the content height at the report) and onscreen2 (whether this list is still on screen then).

The next sighting then names its cause: moves 0 means the scroll never started (moves above 0 alone does not prove it
did, since layout moves count too); up above 0 with moved 0 means something undid a move up, and a negative up means
the list only went down; content2 different from content means the ask raced the layout; onscreen2 false means the list was made again and
this one reported off screen. target is computed as the animated modes compute theirs, just before the ask (which
moves nothing), so it applies to those modes only. The fields come before "newest shown" and "from the end", which stay last
(A11yScrollUITests asserts the last word, and UIKitListArm reads "newest shown true"). The test looks words up by key,
and none of the new keys matches an existing one. No behaviour changes; DEBUG sample code only.

## Weakest premise
That one more sighting will come. If it never fails again, this card closes on the instrumented code with the cause
unknown, and the report says so.
