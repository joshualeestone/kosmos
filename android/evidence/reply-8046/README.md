# Reply and the strip over the box (kosmos#8046 slice C2 part 2)

Taken 2026-12-08 00:00 CST at c9b4dd5e11 (rebased onto android-shell-8046 669d401b90, after review round 1) on a
read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port 5590), headless, through tools/queued-heavy.sh, from
the debug-only `ChatFixtureActivity --es show replying`. The script that drove it is `run.sh`; layout dumps beside four of
the shots (.xml). No crash in the log (FATAL 0). Gradle in the same run: 847 tests, 0 failures. Later
commits change comments and docs only.

Seen once, not since: in the run before this one (at 78f503296c, the same steps), the first Reply after the app's first
launch drew no strip and no keyboard, while the dark and 1.5x Replies in that run did. This run, at the next commit,
showed the strip each time. Whether that tap landed on the menu's Reply is not known (that run kept no device log;
run.sh keeps one since). Tried again at 172503b5e8 (the same app; later commits change comments, docs and run.sh): six
fresh installs, each followed by the same long press and Reply on the app's first launch, all drew the strip and raised
the keyboard (mInputShown=true), and run.sh then gave every expected answer (CHECKS_WRONG=0, FATAL 0). Not reproduced in
seven cold first Replies, so not explained either.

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
