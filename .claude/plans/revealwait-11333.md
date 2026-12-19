# revealwait-11333: the page check for failed sign-ins waits for the page to move, not for 80 ms

Addresses #11333. Built on oneshow-11256 (PR #11320), which changes the same check; opened only once that is in main.

**Finished looks like:** `render-firstrun-reasons-11254.js` gives the same answer on a slow machine as on a fast one. It still fails when the page stops bringing the reason into view.

## The fault
`frRevealReason` moves the page on the next animation frame. The check read the position 80 ms after the words appeared. When a frame took longer than that, CI reported a reason out of view that came into view a moment later (Linux WebKit, ChatGPT, 601 with the limit at 551). Nothing measured points at a fault in the page.

Every miss found in four CI runs (ten, in ChatGPT and Muse) has the same scroll position and line as a Linux WebKit run whose page never scrolls, to the pixel. So each was read before the page moved; none was a page that moved and stopped short.

## The change
Only the check and its README row. No product code.
- **`settled(page, id)`:** waits until the step's scroll position and the line's place are the same over four of the page's own frames. The page asks for its frame before the check does, so its move has happened by then. After 8 seconds without rest it is an error, never a reading.
- It replaces the fixed waits before a reading. It is also used before the readings that say the page did **not** move: an early reading there would have passed wrongly.
- **Two arms per engine at 1280x720:** every frame 150 ms late, the reason is in view; and a control with frames held back, where a reading after 80 ms says out of view and the one after the frames come says in view. The control holds frames instead of slowing them, so a busy machine cannot change its answer.
- **`FRAME_DELAY=150`** runs the whole check with late frames.

## Decisions
- **Count the page's frames, not milliseconds.** A longer fixed wait only moves the limit, and makes every run slower.
- **Not "wait until it is in view".** That would turn a reading into a hope: a page that moves late, or twice, would pass.
- **The waits inside `open` stay.** They pace the presses; they are not readings.

## Weakest part
A page that moved more than four frames after the words would be read too early. Nothing on this step does that today: it asks for one frame, and the scrolling is not animated.


## Checks
Run on 2026-12-17, Chromium and WebKit, 206 arms. "Late" is `FRAME_DELAY=150`. All on the final check, except the guard row, which ran before the round 2 fix (its late run left the Settings arms at normal speed).

| Page | Where | Frames | Result |
|---|---|---|---|
| as it is | Mac | normal, late | 206 of 206, both |
| as it is | Linux container | normal, late | 206 of 206, both |
| `frRevealReason` does not scroll | Mac | normal | 95 failures |
| #11320's "one answer only" guard taken out | Mac | normal, late | 6 failures in each, all "two slow reads" |

## Review
Round 1: the "two slow reads" arm still had a fixed 120 ms wait, and a machine slower than that would have passed it wrongly. It now waits until the page has been handed every late answer. The guard runs above were made after that fix.
Round 2: `FRAME_DELAY` did not reach the Settings arms, which open their own page. It is now set in the script both pages load.
Round 3: nothing to fix. Every caller of `frRevealReason` was read: each asks for the move in the same task as it writes the words.
