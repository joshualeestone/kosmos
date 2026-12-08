# Reactions (kosmos#8046 slice C2 part 3)

Taken 2026-12-07 12:40 CST at 1a0d4bd158 on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port
5590; 44 dp is 74 px), headless, through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity --es show
reactions`. The script that drove it is `run.sh` (give it an output folder); layout dumps beside four of the shots
(.xml). No crash in the log (FATAL 0). Gradle in the same run: 801 tests, 0 failures (ChatReactTest 17). After it,
comments only.

An earlier run (672fcaf972, since rebased) found its check lines saying "no" for every emoji past U+FFFF: the dump
writes those as `&#128077;`, which its search did not decode. `run.sh` decodes them now, and in this run every check
below says YES.

| Shot | What it shows |
|---|---|
| pills-top | under Dana's first message "👍 2" (the person's own: their bubble colour, an edge; spoken "👍, 2, yours", checkable and checked) and "❤️" (spoken "❤️", not checkable: no "Not selected"); under the person's own message a plain "👀" (a layout case the Mac does not send) |
| menu | a long press on Dana's message: the seven quick reactions on one row, the person's 👍 marked ("Remove your 👍"; the others "React with ..."; none checkable), then Reply and Copy text, the menu one width (538 px) |
| menu-mine | a long press on the person's own: Copy text only, no reactions, no Reply |
| dark-pills-top, dark-menu | the same in dark mode |
| large-pills-top, large-menu | 1.5x text: the seven still on one row, Reply and Copy text larger |

Not run: a tap on a pill or a quick reaction toggling it (the fixture has no Mac; the toggle and its repaint are
unit-tested in ChatReactTest and ChatEarlierTest), TalkBack switched on (the pills' and the menu's words and states are read from the dumps; the bubble's custom actions,
React with and Remove your, are not in a dump at all, so they are unit-tested as Chat.reactActions and not seen here).
