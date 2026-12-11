# Pull past the newest message reads the chat now (kosmos#8046 audit, slice I)

Taken 2026-12-08 06:43 to 06:46 CST at 14d032c769 (the code after review round 7) on a read-only boot of the
`moto-g-play-2024-api35` AVD (Android 15, 720x1600, density 268, so 1 dp is 1.675 px; port 5600, no account signed
in), with the debug ChatFixtureActivity. 14d032c769 and 0a1d936c7b predate the branch's rebase onto the shell tip
0c9f39bdfb (2026-12-09) and are no longer ancestors; the rebase changed this branch's code only by dropping a
duplicate import and reordering one call's arguments, so the read was not repeated. Its pull logs `pull read start` and `pull read end` (logcat tag KosmosFixture)
around a 1.5 s wait, standing in for a slow Mac's read, in a scope that outlives the screen as the app's read does.
Drags were sent with `adb shell input motionevent` (DOWN, MOVE 40 px a step, UP) from y 1250 upward.

| Shot | What it shows |
|---|---|
| before | `--es show conversation`, the newest line on screen |
| mid-pull | A 600 px drag up past the end, finger still down: the list lifted (drawn, not stretched) to its cap of twice the threshold, the dots under it |
| reading | 0.4 s after letting go: the list back where it was, the dots in the working line's room while the read is out |
| after | 3 s after letting go: identical to `before` pixel for pixel, so the reader's place did not move |
| search-mid | The same drag with the search row open, finger still down: no lift, no dots |
| history-before, history-after | `--ei older 400` (a long history), at its end: one pull, one read; the two differ only in the status bar's clock (x 87 to 100, y 10 to 28) |

Counted from the log, each run on a fresh launch:

| Case | reads started | reads ended |
|---|---|---|
| 600 px drag (about 179 dp lift asked, capped at 144 dp) | 1 | 1 |
| 200 px drag (about 60 dp of lift, under 72 dp) | 0 | 0 |
| two 600 px pulls, the second 0.2 s after the first while its read was out | 1 | 1 |
| 600 px drag on the long history | 1 | 1 |
| 600 px drag, then Back (the chat closes) 0.3 s into the read | 1 | 1 |
| 600 px drag, then a rotation 0.3 s into the read | 1 | 1 |
| 600 px drag with the search row open | 0 | 0 |
| control: the same drag on a fresh launch right after | 1 | 1 |

The two mid-read cases show the read going on to its end after the screen's wait was ended.

Not measured here:

- The newest message taller than the screen (`--es show tall`): measured at 0a1d936c7b, before the review rounds
  (one read, the screens identical); not retaken.
- The app's own route for the read (ChatHost: `readOnce(markSeen = true)` in the poller's scope, and its /seen): the
  fixture stands in a fake read in a scope of its own, so the mid-read cases show the shape, not that route.
- The haptic tick on arming, and what TalkBack says for the dots ("Refreshing"); the plan says why TalkBack has no
  action.
- Stylus handwriting was turned off on this throwaway boot (`settings put secure stylus_handwriting_enabled 0`) so a
  drag with the search field focused is not taken as handwriting.
