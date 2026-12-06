# kosmos#10105: the notification ask, on an emulator

Taken 2026-12-05 from debug builds of this branch (the commit for each shot is in the table), on a read-only boot of the `moto-g-play-2024-api35` AVD
(Android 15, API 35; port 5590, never kosmos718), run through tools/queued-heavy.sh. No sign-in: the debug-only
`AgentsFixtureActivity` draws the Agents list over two fixed rows with the real ask (`rememberNotifyAsk`, the code
AgentsHost uses), and with `--ez notice true` posts one test notice through `PushNotices.show`:

    adb shell am start -n io.kosmos.app/io.kosmos.app.agents.AgentsFixtureActivity [--ez notice true]

The fixture draws edge to edge with no top inset, so the card sits under the status bar in these shots; the real host
puts the list under its own bars.

| Shot | Commit | What it shows |
|---|---|---|
| ask--light, ask--dark | 3d83d3b627 | a fresh install: the ask above a current list, "Turn on notifications" and "Not now" |
| android-box | 3d83d3b627 | Android's own box, opened by "Turn on notifications" |
| notice-after-allow | 3d83d3b627 | the test notice ("Dana needs you", "on Newsletter") in the shade after Allow |
| ask-360dp-text-default | b143357ce6 | a 360dp-wide screen (720x1600 at 320dpi) at the default text size: the buttons side by side |
| ask-360dp-text-1.3 | b143357ce6 | the same screen at text size 1.3 (Largest until Android 13; Android 14 and later go to 2.0): the buttons wrap onto two lines, neither squeezed |
| ask-360dp-text-1.5 | 2207ca233a | the same screen at text size 1.5: the buttons stacked, each full width (2.0 was not shot) |
| settings-after-refused-twice | 16b24b923a | the third tap after two refusals: Android shows no box, so Kosmos's notification settings open |

ask--light and ask--dark predate the button layout's later changes (wrapping, then full-width stacking at 1.5); at the
default text size on a wide screen the buttons still sit side by side as shown, which ask-360dp-text-default confirms
on the later code.

What the first run (3d83d3b627) measured, in order, on fresh installs:

- Before Allow, the test notice was refused: `PushNotices.show` returned false (the bug this card fixes, as a control).
- "Turn on notifications" opened Android's box; after Allow, `dumpsys package` read `POST_NOTIFICATIONS: granted=true`.
- After Allow, the same test notice returned true and `dumpsys notification` listed it once.
- Relaunched after Allow, the ask was gone (no "Turn on notifications" in the screen's view tree).
- A second fresh install, "Not now": relaunched, the ask was gone and the permission stayed not granted.
- No `FATAL EXCEPTION` in the log.

Then, from the build of commit 16b24b923a (`PushLogic.afterAsk` reading Android's rationale flag before and after
the request), 318 tests, 0 failures, 0 errors, 0 skipped, and on the same emulator. Between attempts only the app's
saved answer was removed (`run-as` deleting the ask's SharedPreferences file), which leaves Android's permission state as
it was:

- First refusal in the box: the app stayed on its own screen, no settings.
- Second refusal in the box: the app stayed on its own screen, no settings (Android then marks the permission
  `USER_FIXED`).
- A third tap: Android showed no box, and Kosmos's notification settings opened.
- On a fresh install, Back on the box (closed unanswered): the notification settings opened.
- On a fresh install, Allow: the app stayed on its own screen with the permission granted.
- No `FATAL EXCEPTION` in the log.

Not checked here: the ask over a live Mac's list (needs a sign-in, which waits for a separate test account), and
Android 12 or older. There the ask is offered only when the app's notifications are switched off in settings, and
on every visit until they are on or the person says Not now (there is no box, so nothing marks it asked), and Turn on
notifications opens those settings (a later change, kosmos#10105 notifyoff; pinned by `PushLogicTest` and
`PushNoticesTest`; the AgentsHost wiring between them has no test, and none of it has run on a device below 33).
