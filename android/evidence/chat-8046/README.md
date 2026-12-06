# kosmos#8046 slice 3: the native chat, on an emulator

Retaken 2026-12-05 after review round 7 (the build of commit 834d1f6f2a plus that round's changes, committed with them; the build of commit 43a9282ca4,
after review round 28, drew all eight again and matched them pixel for pixel below the status bar, the loading dots aside), on a read-only boot of the `moto-g-play-2024-api35` AVD (port 5590, never kosmos718), from the debug
build's `ChatFixtureActivity`, which draws `ChatScreen` over fixed rows (no Mac involved):

    adb shell am start -n io.kosmos.app/.chat.ChatFixtureActivity --es show <conversation|empty|loading|failed>
    adb shell cmd uimode night <no|yes>

| Shot | What it shows |
|---|---|
| chat--conversation--light/dark | day lines (Yesterday, Today), a Kosmos line, runs with the time under the last bubble, bold/code/link text, a row the Mac could not deliver with "try again", a phone-sent message that failed ("Not sent. Tap to try again." and the Mac's reason), a draft in the box with the send arrow |
| chat--empty--light/dark | "No messages with Dana yet" |
| chat--loading--light/dark | the dots loader and "Loading the conversation…" |
| chat--failed--light/dark | three missed reads: "Your computer isn't answering" and "Open this chat on your computer's board" |

These are fixtures. They show drawing, not a live Mac: see the plan's "Not device-verified" list. Each shot was taken only after the
device reported `ChatFixtureActivity` in focus.

## The keyboard (added after review, Liu Kang m8233)

Typing with the keyboard up, the same fixture full screen, on the read-only moto-g-play-2024 emulator:

| Shot | Android | What it shows |
|---|---|---|
| chat--keyboard-android14-before | 14 (API 34), before this change | Android pans the window (dumpsys `adjust=pan`): the box is half under the keyboard, the header and back arrow slide off the top |
| chat--keyboard-android14-after | 14, with it | the window resizes (`adjust=resize`): header on screen, box on the keyboard |
| chat--keyboard-android15 | 15 (API 35), with it | edge to edge: the chat's imePadding lifts the box and the window does nothing (`adjust=nothing`) |

Below Android 15 the app is not drawn edge to edge, so imePadding reads nothing and the window has to make room; from
15 it is, and the window must not also move (inside the app's tabs it would count the keyboard twice, measured on the
wiring branch, chatwire-8046). Android 13 and earlier take the same resize call and were not measured.

With the keyboard up the newest rows stay in view: a reader at the end stays there when the list shrinks (Android 14
with the window resizing, 15 with imePadding). The Android 15 shot is retaken at the final keyboard code (the wiring
branch at 12737c8a6e, whose chat code behaves as this branch's but for the long-press menu's text-size wrap and the
bubble width following the app's text size; that branch does not yet have the app's text size, which the fixture does
not use), with the window reading `adjust=nothing` while open and after Home and back. The Android 14 shot is from
the first version of that follow (4ee201d20a); later rounds refined the follow (a scroll taken over, the capsule's
end test, a row arriving in the same frame) and the bookkeeping, not the Android 14 resize itself, and it is not
re-shot.
