# pulsegap-11161: the working-pulse check allows for the time between frames (kosmos#11161)

Addresses #11161.

## Finished looks like
- With 300 to 400 ms stalls, and with evenly slow frames at about 167 ms, the check passes on an unbroken page in WebKit and Chromium.
- A made-up colour jump across one long gap fails if it is bigger than that gap allows, in both.
- A red prints the time gap beside the step.

## Design
- The watch reads the working card and a copy of it that is never rebuilt, on the same frame. Over any gap the pulse moves both alike, so the step that counts is what the card moved beyond its copy. The limit stays 2.5.
- A permanent control makes a snap across one 400 ms gap near the greenest point and requires it to be caught.
- `PULSE_DELAYS` slows the watch, for proving the check by hand. CI never sets it.

## Rejected
- Raising the limit: the real snap is about 5 and a 410 ms gap alone moved 3, so there is no safe number.
- Working out the expected movement from the keyframes: it would copy the page's timing into the check, and go wrong when the design changes.

## Decided
- Only the check changes, not the page.

## Weakest part
- The copy depends on the page's own pin to share the card's clock. With the pin switched off, the check still went red in both browsers, because a rebuilt card then parts from its copy.
- WebKit's card and copy differed by up to 1.5 on an unbroken page, so the margin to 2.5 is about 1. If a red shows an excess under 3 with no rebuild, look at this first.

## Proofs (Mac, headless, 2026-12-15)
| Run | Chromium excess | WebKit excess | Check |
|---|---|---|---|
| normal | 0.00 | 1.50 | pass |
| evenly slow, 150 ms added (94 to 98 frames in 16 s) | 0.00 | 1.00 | pass |
| 130 ms, every 8th 300 ms | 0.00 | 1.00 | pass |
| 130 ms, every 8th 400 ms | 0.00 | 1.00 | pass |
| the page's pin switched off | 5.00 | 5.50 | fail |
| the pin off, with the 400 ms stalls | 4.50 | 5.50 | fail |

The made-up snap read 4.00 to 5.00 in the four runs on an unbroken page. The first version of that control failed: the page pins again on `animationstart` and undid the jump, so the jump is now made after that.
