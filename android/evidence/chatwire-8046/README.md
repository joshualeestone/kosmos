# kosmos#8046: the native chat and the keyboard

Taken 2026-12-05 on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port 5590, never kosmos718),
through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity` (fixed rows, no sign-in), with the keyboard
opened by a tap in the message box.

| Shot | What it shows |
|---|---|
| chat-keyboard-full-screen | the chat drawn full screen, as the app now draws it (tab bar hidden): the header stays, the box sits on the keyboard |
| chat-keyboard-inside-tabs | the same chat drawn inside the tabs' Scaffold (`--ez tabs true`), padding consumed: the header is slid off screen and the box floats above the keyboard |

In all three runs (full screen, inside the tabs with and without the padding consumed) the fixture logged the window's
keyboard mode as 16 (resize), which ChatScreen sets while it is drawn. Inside the tabs the result was the same with and
without the padding consumed. That is why the app hides the tab bar under the chat rather than keep it.

Not shown: the tap on a real Agents list opening the chat, which needs a signed-in Mac (no emulator sign-ins with the
review account, Liu Kang m8113).
