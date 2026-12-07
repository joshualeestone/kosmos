# The line over a reply (kosmos#8046 slice C2 part 1)

Taken 2026-12-07 10:4x CST at cb53334438 on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port
5590), through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity --es show replies` (12 older messages
left out). Layout dumps beside three of the shots (.xml). No crash in the log.

| Shot | What it shows |
|---|---|
| replies-top | the two replies right under Dana's first message have no line on screen (each has a 2 px speaking line before it in the dump, "Answers Dana: Here are the two drafts ..."); Dana's reply to an earlier message of the person's reads "You: Thanks, I prefer the short one." |
| replies-end | "Original message is further back" (an original from before the 12 left out), "Dana: Here are the two drafts ..." with Dana's own leading name dropped, "Original message unavailable", the long original cut to two lines with an ellipsis; "Perfect, send it." right under its original has none |
| dark-replies-top, dark-replies-end | the same in dark mode |
| large-replies-end | 1.5x text: the lines wrap to two and keep the bar |
| conversation | the usual fixture, no replies: no line at all |

In every dump each spoken line ("Answers ..." or "Original message ...") is followed by the reply's own text as the next
spoken node. Not run: TalkBack switched on (so two stops per reply, where the iPhone has one, are not heard), a
right-to-left language (the bar's mirroring is read from the code).
