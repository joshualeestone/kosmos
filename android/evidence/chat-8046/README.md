# kosmos#8046 slice 3: the native chat, on an emulator

Taken 2026-12-05 at commit ff1107d4b9 (before the review rounds), on a read-only boot of the `moto-g-play-2024-api35` AVD (port 5590, never kosmos718), from the debug
build's `ChatFixtureActivity`, which draws `ChatScreen` over fixed rows (no Mac involved):

    adb shell am start -n io.kosmos.app/.chat.ChatFixtureActivity --es show <conversation|empty|loading|failed>
    adb shell cmd uimode night <no|yes>

| Shot | What it shows |
|---|---|
| chat--conversation--light/dark | day lines (Yesterday, Today), a Kosmos line, runs with the time under the last bubble, bold/code/link text, a row the Mac could not deliver with "try again", a phone-sent message that failed ("Not sent. Tap to try again." and the Mac's reason), a draft in the box with the send arrow |
| chat--empty--light/dark | "No messages with Dana yet" |
| chat--loading--light/dark | the dots loader and "Loading the conversation…" |
| chat--failed--light/dark | three missed reads: "Your computer isn't answering" and "Open this chat on your computer's board" |

These are fixtures. They show drawing, not a live Mac: see the plan's "Not device-verified" list. The review rounds after
them changed the failed lines (the row's line is now grey, as on the iPhone) and what shows under the loading and failure
states; the shots are retaken at the end of the review.
