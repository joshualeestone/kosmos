# replyfiles-8046: the replying-to line above a message with files (kosmos#8046 slice C2 follow-up)

Read-only emulator (moto-g-play-2024-api35, API 35, port 5590, headless, no sign-in), the debug chat fixture. Built at
d8ac88b776 (on android-shell-8046 before the emoji picker merged; Gradle 865/0). `run.sh <output folder>` retakes every
shot and checks each answer against the expected one (CHECKS_WRONG).

| Shot | What it shows |
|---|---|
| replyfiles.png | Dana's message with files answering the person's first message: "You: Please draft the December newsletter." after a bar, above its words and cards |
| files-plain.png | The same message answering nothing (control): no line |
| dark-replyfiles.png | Dark mode |
| large-replyfiles.png | Text at 1.5x |

TalkBack's words for the line ("Answers You: Please draft the December newsletter.") are read from the layout dump, the
line's own stop just before the message, as on a message without files. CHECKS_WRONG 0, FATAL EXCEPTION 0.

Not seen: TalkBack switched on, a real phone, a reply right under its original (the line is then hidden and only
spoken, as for any message; the same code path).
