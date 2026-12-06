# kosmos#8046: the native chat and the keyboard

Taken 2026-12-05 on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port 5590, never kosmos718),
through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity` (fixed rows, no sign-in), with the keyboard
opened by a tap in the message box.

| Shot | What it shows |
|---|---|
| chat-keyboard-full-screen | the chat drawn full screen, as the app now draws it (tab bar hidden): the header stays, the box sits on the keyboard |
| chat-keyboard-inside-tabs | the same chat drawn inside the tabs' Scaffold (`--ez tabs true`), padding consumed: the header is slid off screen and the box floats above the keyboard |

Each case was run twice: once with the window's keyboard mode set to resize while the chat showed (an experiment, logged
as 16) and once with the default (logged as 0). Inside the tabs, the header slid off in every run, with and without the
padding consumed. Full screen, the result was the same in both modes, so the resize setting was taken out. That is why
the app hides the tab bar under the chat rather than keep it. The two shots here are from the resize build; the
default-mode shots matched them by eye and were not kept.

Not shown: the tap on a real Agents list opening the chat, which needs a signed-in Mac (no emulator sign-ins with the
review account, Liu Kang m8113).
