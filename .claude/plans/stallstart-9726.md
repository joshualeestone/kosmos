# stallstart-9726: the animated stalled scroll's stall starts after the scroll's first move (kosmos#9726)

## Finding
`A11yScrollUITests.testRecordOnlyWithoutTheStallGraceAnAnimatedStalledScroll` failed twice on one CI job with
`moved 0, window false, dragged false`: the scroll never ran.

The cause is in the sample harness, `ChatList.sampleA11yScroll`, mode "stalledAnimated":
- It asks for the scroll (personScrolls), starts an animated setContentOffset, and holds the main thread 0.6 s at a
  fixed 0.08 s.
- The list takes a fingerless scroll as the person's only if its first move comes within personScrollAsk (0.5 s) of
  the ask (ChatList.swift, the `CACurrentMediaTime() - personAskedAt < ChatList.personScrollAsk` test in scrollViewDidScroll).
- If the animation's first frame comes after 0.08 s (a slow CI simulator), the stall comes first. The first move then
  lands about 0.68 s after the ask, no window opens, and the list keeps the reader at the end: exactly the failure line.

Its sibling with the stall grace runs the same race, and passed in the same job by timing.

## Change
The stall starts once the list has moved from where the scroll began. The harness checks every 20 ms, for at most 1 s,
then stalls anyway. The test then reaches the question it records: whether the display's later frames or the overdue
lapse check run first. Test-only code (#if DEBUG); no product behaviour changes.

## Not changed, noted on the card
A real stall of more than 0.5 s between a VoiceOver scroll's ask and its first frame would have the same effect for a
person: their scroll is held at the end. That is a product question, about personScrollAsk, not this flake.

## Weakest premise
That the first frame came after 0.08 s on CI. It is inferred from the report (every field reads "never moved") and
from the code path, not measured on the CI simulator. If the next sighting with this change in still reads moved 0,
the cause is elsewhere: the scroll not starting at all.
