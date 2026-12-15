# pulsegap-11161: the working-pulse check allows for the time between frames (kosmos#11161)

Addresses #11161.

## Finished looks like
- With 300 to 400 ms stalls, and with evenly slow frames at about 167 ms, the check passes on an unbroken page in WebKit and Chromium.
- A made-up colour jump across one long gap fails if it is bigger than that gap allows, in both.
- A red prints the time gap beside the step.

## Design
- The watch reads the working card beside a copy of it that is never rebuilt. The page runs every pulse on one clock, so over any gap the two stay together, and being apart is the snap. The limit stays 2.5.
- The copy is read just before and just after the card, and only a colour outside that range counts. Measured: in WebKit a pulse's opacity moves on between two reads in one step (a 200 ms wait moved it), in Chromium it does not, so a stall between two single reads could part them.
- A permanent control makes a snap after a gap of 400 ms or more, while the copy is at 0.8 or more of the swing just measured, and requires it to be caught. The jump and its reading are in one step, so a stall cannot shrink it.
- `PULSE_DELAYS` slows the watch and the control, for proving the check by hand. CI never sets it.

## Rejected
- Raising the limit: the real snap is about 5 and a 410 ms gap alone moved 3, so there is no safe number.
- Working out the expected movement from the keyframes: it would copy the page's timing into the check, and go wrong when the design changes.
- Comparing how far the card and the copy each moved since the last reading (the first version, changed after review round 1): it read up to 1.50 in WebKit on an unbroken page, and its control could fail if a stall came just after the jump.

## Decided
- Only the check changes, not the page.

## Weakest part
- The copy depends on the page's own pin to share the card's clock. With the pin switched off the check goes red in both browsers, because the two then run apart.

## Proofs (Mac, headless, 2026-12-15): furthest apart
| Run | Chromium | WebKit | Check |
|---|---|---|---|
| normal | 0.00 | 0.50 | pass |
| evenly slow, 150 ms added (96 to 98 frames in 16 s) | 0.00 | 0.50 | pass |
| 130 ms, every 8th 300 ms | 0.00 | 0.50 | pass |
| 130 ms, every 8th 400 ms | 0.00 | 0.00 | pass |
| the page's pin switched off | 6.00 | 6.00 | fail |
| the pin off, evenly slow | 5.00 | 6.00 | fail |
| the pin off, with the 400 ms stalls | 6.00 | 6.00 | fail |

The made-up snap read 5.00 in both browsers in every run. After these runs only the control's wait changed (from a fixed 5 to 0.8 of the measured swing); the normal, 400 ms stall and pin-off rows were run again after it, with the same verdicts and nothing over 0.50 on an unbroken page.

Not covered here: a fault that moves the card and its copy alike. The check's own full-cycle swing test, before the watch, covers a pulse that does not move.
