# askclock-9726: a person's scroll whose first move is held past personScrollAsk still opens its window

Card: kosmos#9726 (A11yScrollUITests flake: "the person's-scroll window never opened, dragged false").

## What the failure showed

CI run 50926025402, `testWithTheWindowByTheClockAStalledScrollIsPutBackAtTheEnd`, events
`ask@0/mv:n@991/mv:n@1593/.../askgone@1596/mv:o:p@1717`. The sample queues its first move 50 ms after the ask, but it ran at
991 ms: the runner held the main thread about 940 ms, before the test's own 0.6 s stall. The ask was read as waiting by the
clock (`now - personAskedAt < personScrollAsk`, 0.5 s), so that move was "no ask" and no window opened. The ask's own
release timer (due at 550 ms) ran only at 1596 ms, after the moves queued ahead of it.

## Built

- `ChatList.swift`: `askWaiting()`. An ask waits until its release timer has cleared it (`personAskedAt > 0`), not until the
  clock passes personScrollAsk. Used at both places that read the ask: the move that opens the window
  (scrollViewDidScroll), and `fingerlessAhead` at a scroll's end.
- DEBUG only: `KOSMOS_SAMPLE_ASKBYCLOCK=1` keeps the old clock read (the control arm), and sample mode `heldAsk`
  ("stepped" with the main thread held 0.95 s by a block of its own queued before the first move, so the first move
  and the ask's release timer both run late and their order decides the result, as in the CI run).
- `A11yScrollUITests`: `testAScrollHeldBeforeItsFirstMoveIsStillThePersons` (window opens, no pins, moved over 300, not at
  the end) and its control `testWithTheAskByTheClockAHeldScrollOpensNoWindow` (no window). `ui-sample.sh`: the class
  count goes from 12 to 14.

## What it covers

Scrolls whose moves are main-queue blocks, which is every sample scroll and the CI failure. An animated scroll
(VoiceOver's own, the scroll keys) moves on display frames, which are not ordered with the release timer, so a stall
before its first frame can still let the ask go first, as before. That case is not covered and not claimed.

## Decided

- **The timer, not a longer number.** Any personScrollAsk can be beaten by a longer stall, and a longer one lets a scroll
  nobody asked for be taken for the person's. The timer and the moves share the main queue, so a held thread delays both.
- **Accepted cost:** under a stall the ask is kept past personScrollAsk, so a move nobody asked for that runs before the
  overdue timer is taken for the person's. A display frame or other run-loop source is not ordered with `asyncAfter`
  blocks, so it can run first. The clock read made the opposite mistake under the same stall (it missed the scroll that
  was asked for), and that mistake is the one CI saw. Not tested: no arm runs a stray move inside a held ask.
- **The release timer is due at personScrollAsk, not 0.05 s after it.** The margin was there so the timer never ran
  before the clock read gave up; with the timer as the rule, it would only have widened every ask by 50 ms.
- **Unchanged:** an ask whose scroll never moves is still let go when its timer runs (the "still" arm), and one ask still
  opens one window.

## Not yet run

There is no simulator on this Mac, so the held arm and its control first run on the PR's iPhone CI (label ui-ready). Read
that run's two UI-NOTE lines before calling the card done. The control's `mv:n@` check (that the held scroll moved at
all) is the assertion most at risk on that first run.

## Weakest premise

That overdue main-queue `asyncAfter` blocks run in deadline order, so a move queued with an earlier deadline runs before the
release timer. The failing run's log shows that order (moves at 991 and 1593 ms before `askgone` at 1596 ms), and the held arm tests it: its hold is a block of its own, so the first move and the timer
are both overdue when it ends. A failure whose events show `askgone` before the first move would disprove it.
