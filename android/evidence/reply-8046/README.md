# Reply and the strip over the box (kosmos#8046 slice C2 part 2)

Taken 2026-12-07 11:18 CST at 4146a1dc54 on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port
5590), headless, through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity --es show replying`. The script
that drove it is `run.sh`; layout dumps beside four of the shots (.xml). No crash in the log (FATAL 0). Gradle in the
same run: 775 tests, 0 failures.

| Shot | What it shows |
|---|---|
| replying-end | a pending reply: "Answers Dana: Sent to the printer." over it, a refused one with "Original message is further back", the Mac's reason without its "Press x" sentence, and "Send as a new message" |
| menu-agent | a long press on Dana's message: Reply and Copy text |
| menu-mine | a long press on the person's own: Copy text, no Reply |
| strip | after Reply: "Replying to Dana: Sent to the printer." over the box with its x, the keyboard up (mInputShown=true) |
| strip-rotated, strip-back | the strip kept through a turn to landscape and back |
| stopped | after the x: the strip gone, the box as before |
| dark-strip | the same in dark mode |
| large-strip, large-replying-end | 1.5x text: the strip and the pending lines wrap and keep their bar |

Not run: TalkBack switched on (the announce on Reply and the box's state description are read from the dumps, not
heard), a send through a real Mac (the fixture's send answers yes; the request's reply_to is unit-tested in
ChatReplyTest).
