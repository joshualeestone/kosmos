# kosmos#8046: the native chat and the keyboard

Taken 2026-12-05 on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port 5590, never kosmos718),
through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity` (fixed rows, no sign-in), with the keyboard
opened by a tap in the message box. `--ez tabs true` draws the chat as MainActivity's BoardHost does: a Scaffold with
the tab bar, a padded and consumed Column, the chat in a weighted Box.

| Shot | What it shows |
|---|---|
| inside-tabs-keyboard-before | inside the tabs, before the fix: the window slid up as well as the chat's own keyboard padding, so the header is off screen and the box floats far above the keyboard |
| inside-tabs-keyboard-after | the same layout with the fix: the header stays and the box sits on the keyboard |
| full-screen-keyboard-after | the chat on its own with the fix, unchanged from before it |
| as-shipped-keyboard | as the app draws it: inside BoardHost's layout with the tab bar left out (`--ez bar false`, as on the iPhone, #7847), with the fix |

How the cause was found, by taking one piece away at a time (shots not kept): the chat alone and the chat in a
Scaffold alone were right; the chat in a Column with a weighted Box slid, with or without the Scaffold, the tab bar
and the consumed padding. Setting the window to do nothing for the keyboard at the activity's start fixed every one.

What the window manager read (`dumpsys window`, the `sim=` of the fixture's window), with the fix:

- chat open, full screen and inside the tabs (padding consumed or not): `adjust=nothing`;
- before the chat: `adjust=pan` (the fixture's mode is unspecified and Android resolved it to pan);
- after the chat's back arrow (the fixture leaves the activity up, as AgentsHost does): the window's own unspecified
  mode is put back, and Android resolves it again on the next view visibility change. With `--ez board true` (a scroll
  container that shows in the same composition the chat leaves, as the board WebView does when the chat hands back to
  the board or a notification is tapped) it read `adjust=resize`; without one, nothing changes visibility and it still
  read `adjust=nothing`, which is Back onto the Agents list (the WebView stays hidden; the list has no text box, and
  any way to the board shows the WebView).

Those readings are of an unspecified window mode, which MainActivity had before this branch merged the shell
(987b641e71). The shell declares `adjustResize` on MainActivity, and the fixture now takes `--ez resize true` to give
its window the same declared mode. Read again on Android 15 at d38a81235b with it: `adjust=resize` before the chat,
`adjust=nothing` with the chat open and after Home and back, and `adjust=resize` after the back arrow (the hold puts
the declared mode back at once, with no visibility change needed). Without `--ez resize` the window still read
`adjust=pan forwardNavigation` before the chat, as above.

Set without posting, from the composition, the change never reached the window manager (it still read
`adjust=pan`), which is why ChatScreen posts it.

Android 14 (the read-only moto-g-play-2024 emulator, API 34, the same fixture). There the window is not edge to
edge, so the chat's imePadding reads nothing and Android pans the window: the box sits on the keyboard but the header
and back arrow slide off the top (`android14-as-shipped-keyboard-pan.png`, dumpsys `adjust=pan`, full screen too, so
it is the chat itself). Below Android 15 the hold sets resize instead of nothing: the window shrinks above the
keyboard and the header stays (`android14-as-shipped-keyboard-resize.png`, `android14-full-screen-keyboard-resize.png`,
dumpsys `adjust=resize` in all three layouts).

Android 15, rebuilt at the iteration 19 code: still `adjust=nothing` after Home and back with the chat open, and
`mInputShown=false` after Back closes the chat with the keyboard up.

Not shown: Android 13 and earlier (the resize path is the same call, measured on 14 only); the tap on a real Agents
list; and the real board WebView after a chat (the readings above use a debug ScrollView in its place). The last two
need a signed-in Mac (no emulator sign-ins with the review account, a review ruling).
