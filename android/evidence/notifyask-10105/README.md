# kosmos#10105: the notification ask, on an emulator

Taken 2026-12-05 from the debug build of commit 3d83d3b627, on a read-only boot of the `moto-g-play-2024-api35` AVD
(Android 15, API 35; port 5590, never kosmos718), run through tools/queued-heavy.sh. No sign-in: the debug-only
`AgentsFixtureActivity` draws the Agents list over two fixed rows with the real ask (`rememberNotifyAsk`, the code
AgentsHost uses), and with `--ez notice true` posts one test notice through `PushNotices.show`:

    adb shell am start -n io.kosmos.app/io.kosmos.app.agents.AgentsFixtureActivity [--ez notice true]

The fixture draws edge to edge with no top inset, so the card sits under the status bar in these shots; the real host
puts the list under its own bars.

| Shot | What it shows |
|---|---|
| ask--light, ask--dark | a fresh install: the ask above a current list, "Turn on notifications" and "Not now" |
| android-box | Android's own box, opened by "Turn on notifications" |
| notice-after-allow | the test notice ("Dana needs you", "on Newsletter") in the shade after Allow |

What the run measured, in order, on fresh installs:

- Before Allow, the test notice was refused: `PushNotices.show` returned false (the bug this card fixes, as a control).
- "Turn on notifications" opened Android's box; after Allow, `dumpsys package` read `POST_NOTIFICATIONS: granted=true`.
- After Allow, the same test notice returned true and `dumpsys notification` listed it once.
- Relaunched after Allow, the ask was gone (no "Turn on notifications" in the screen's view tree).
- A second fresh install, "Not now": relaunched, the ask was gone and the permission stayed not granted.
- No `FATAL EXCEPTION` in the log.

Not checked here: the ask over a live Mac's list (needs a sign-in, which waits for a separate test account), and
Android 12 or older (below API 33 the ask is never offered, pinned by `PushLogicTest`).
