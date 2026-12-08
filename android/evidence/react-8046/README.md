# Reactions (kosmos#8046 slice C2 part 3)

Taken 2026-12-08 01:35 CST at 30d88b5b01 (rebased onto android-shell-8046 1dabaaa090, after review round 1) on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port
5590; 44 dp is 74 px), headless, through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity --es show
reactions`. The script that drove it is `run.sh` (give it an output folder); layout dumps beside four of the shots
(.xml). No crash in the log (FATAL 0). Gradle in the same run: 865 tests, 0 failures (ChatReactTest 17). After it,
comments and docs only.

`run.sh` checks each answer against the expected one and ends with CHECKS_WRONG; this run: 0. (An earlier run, on a
head since rebased, read every emoji past U+FFFF as missing: the dump writes those as `&#128077;`, which its search did
not decode. It decodes them now.)

| Shot | What it shows |
|---|---|
| pills-top | under Dana's first message "👍 2" (the person's own: their bubble colour, an edge; spoken "👍, 2, yours", checkable and checked) and "❤️" (spoken "❤️", not checkable: no "Not selected"); under the person's own message a plain "👀" (a layout case the Mac does not send) |
| menu | a long press on Dana's message: the seven quick reactions on one row, the person's 👍 marked ("Remove your 👍"; the others "React with ..."; none checkable), then Reply and Copy text, the menu one width (538 px) |
| menu-mine | a long press on the person's own: Copy text only, no reactions, no Reply |
| dark-pills-top, dark-menu | the same in dark mode |
| large-pills-top, large-menu | 1.5x text: the seven still on one row, Reply and Copy text larger |
| files-pills | `--es show reactfiles`: Dana's message with files (slice E1's cards) and the person's 🚀 under the cards (spoken "🚀, yours"); no long-press menu there yet (E1's file-row menu follow-up), so TalkBack can remove it by its pill but has no React with on that message |

Not run: a tap on a pill or a quick reaction toggling it (the fixture has no Mac; the toggle and its repaint are
unit-tested in ChatReactTest and ChatEarlierTest), TalkBack switched on (the pills' and the menu's words and states are read from the dumps; the bubble's custom actions,
React with and Remove your, are not in a dump at all, so they are unit-tested as Chat.reactActions and not seen here).
