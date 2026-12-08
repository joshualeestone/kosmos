# Pull past the newest message reads the chat now (kosmos#8046 audit, slice I)

Taken 2026-12-08 06:02 to 06:05 CST at 0a1d936c7b on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15,
port 5600, no account signed in), with the debug ChatFixtureActivity. Its pull logs `pull read start` and
`pull read end` (logcat tag KosmosFixture) around a 1.5 s wait, standing in for a read of a slow Mac. Drags were sent
through the emulator console (`event mouse`), 20 px a step.

| Shot | What it shows |
|---|---|
| before | `--es show conversation`, the newest line on screen |
| mid-pull | A drag of 600 px up past the end, finger still down: the list is lifted (drawn, not stretched) and the dots fade in, in the space it opens |
| after | 3 s after letting go: identical to `before` but for the status bar's rows (8 to 31), so the reader's place did not move. One `pull read start` / `pull read end`, 1.5 s apart |
| search-after | The same drag with the search row open: no read logged |
| tall-before, tall-after | `--es show tall` (the newest message taller than the screen), at its end: one pull, one read, and the two screens are identical row for row |

Counted from the log, each against a control in the same run:

- A drag of 200 px (a lift under 72 dp): 0 reads. The 600 px drag just before and after it: 1 read each.
- With the search row open: 0 reads. Closed again, the same drag: 1 read.
- Two 600 px pulls, the second let go 0.2 s after the first, while its read was out: 1 read.

Notes:

- With the search field focused, the console's drag was first taken as stylus handwriting (the keyboard's "Try out your
  stylus" sheet); that run is not counted. Stylus handwriting was turned off on this throwaway boot
  (`settings put secure stylus_handwriting_enabled 0`) and the search case run again.
- The haptic tick and TalkBack were not checked here; the plan says why TalkBack has no action.
