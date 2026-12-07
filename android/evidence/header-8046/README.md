# kosmos#8046 slice D: the chat header's status line and the "is working" line

Taken 2026-12-07 08:4x CST at 30272b0ae0 (the converged code) on a read-only boot of the `moto-g-play-2024-api35` AVD
(Android 15; port 5590), through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity` (fixed rows, no Mac, no
sign-in). `--es status` gives Dana a list row; `--ez lost true` reads the chat as not answering. No crash in the log.

| Shot | What it shows |
|---|---|
| light-working, dark-working | "Working" in grey under the name; "Dana is working" with the dots at the conversation's foot |
| light-asked, dark-asked | "Question" in amber, semibold; no working line |
| light-needs, dark-needs | a working agent the board counts as needing the person: "Issue" in red, semibold (never a red Working); no working line |
| light-idle, light-stopped | "Idle" in grey; "Not running" in red |
| light-lost, dark-lost | a working agent whose chat stopped answering: the plain word "Working" in grey, regular, and no working line |
| light-nostatus | no list row: the name only |
| light-tall | the newest message taller than the screen, working: followed to its last line, which ends above the working line (text bottom 1349 px, line top 1421 px), no capsule |
| light-scrolled-capsule | earlier messages, scrolled up, a message arriving: the capsule above the working line (capsule bottom 1413 px, line top 1421 px) |
| large-working, large-asked | text at 1.5x: the header grows to fit the name and the word |

Measured in the same run, from the screen's layout dump: the newest message's bounds are the same with and without the
working line ([369,1030][677,1066] both), so its coming and going moves nothing; at the newest message with the agent
working, no capsule.

Not shown: TalkBack switched on (the header and the line are each one node, read from the code), a drag starting on the
dots (a Compose Canvas, which takes no touches; reasoned), Reduce Motion.
