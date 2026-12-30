# watchflag-9726 (kosmos#9726)

## Problem
CI run 52645729409: testWithTheAskByTheClockAHeldScrollOpensNoWindow failed its control "no move of the held scroll
was seen" (no mv:n@) while the report said moved 450, moves 0. The runner stalled past the sample's 4 s watch
(askgone at 5655 ms), so every queued heldAsk move ran after debugPinsUntil, and scrollViewDidScroll counts moves,
the highest point, "below" and the mv: events only while CACurrentMediaTime() < debugPinsUntil.

## Call
Count those four, and the pin count in pin(), while the sample is open, from the ask until its report is sent: debugDragT0 > 0 (set at the ask,
cleared by finish() as it reports), OR'd with the old clock window so the other samples that set debugPinsUntil
(focus, go-to) keep their behaviour. The report is queued at watch + 0.1 s, after every move's deadline, so on a
stalled runner the moves still run before it.

## Pins too (review round 2)
The pin count had the same clock window, so testWithTheWindowByTheClockAStalledScrollIsPutBackAtTheEnd (pins > 0)
could flake the same way on a stall over 4 s, and a report could show moves with pins 0 after pin() put the list
back. Widening it adds only pins between the watch's end and the report: on a normal run 0.1 s; on a stalled one,
the late pins. A late pin in a fix-on arm (pins 0) is a real pin-back, which moved and atEnd assert too.

## Rejected
- A longer watch: a longer stall still beats it.
- A new flag: debugDragT0 already marks exactly this span (debugDrag() gates on it).

## Weakest premise
That the stalled run's moves ran before finish(). GCD main-queue asyncAfter blocks with earlier deadlines run first
once the thread frees; the only evidence is the run's own report (moved 450 at report time), and nothing in the
change asserts the order. It holds for the modes that queue their moves (stepped, stalled, heldAsk); the animated
modes' frames come from the display.

## Test
iOS only, DEBUG only. No simulator on the fleet Mac: proven on hosted iPhone CI (ui-ready label). The failing test is
a flake under runner stalls, so the proof is the A11yScroll suite staying green, not a reproduction.
