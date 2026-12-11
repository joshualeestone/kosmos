# kosmos#10105: the Android app asks for notification permission

Part of #8046. Branch `notifyask-10105`, based on Liu Kang's agents-8046 head 8a4193c625 (fetched from the local
agents-8046 worktree during the CI-jump hold; not yet on origin).

## Finished looks like

- A fresh install on an Android 13+ emulator shows the ask on the Agents list once a connected Mac's agents are on it and
  current (`PushLogic.offersAsk`), never at launch or sign-in, and Android's own permission box opens from its button.
- After Allow, a test notice posted through `PushNotices.show` (the path a real push takes) shows; before Allow it does not.
- The rule, the stored answer and the agentsCurrent condition are unit-tested; Gradle exit 0 with the expected count.

## What changes

- `PushLogic.asksAtRunTime(sdkInt)` and `PushLogic.granted(sdkInt, permissionGranted)`: below API 33 notices are on from
  install and the ask is never offered.
- `push/NotifyAskStore`: the person's answer (asked, or Not now), kept in SharedPreferences across launches, as the
  iPhone keeps `askDismissed`. Whether the permission is granted is never stored: it is read from Android, and read again
  each time the app comes to the front, so a change in Android's settings is seen.
- `Agents.agentsCurrent(feed)`: a list of agents, fresh in this run and not marked not updating (the iPhone's `!stale`).
- `agents/AgentsHost.rememberNotifyAsk(agentsCurrent)`: the wiring, shared by AgentsHost and the debug fixture.
  Turn on notifications marks the ask as asked and launches `RequestPermission(POST_NOTIFICATIONS)`; Not now hides it
  for good. Asked is kept before the box shows, so the in-app ask is offered once.
- A deliberate difference from the iPhone, not parity: iOS's alert cannot be closed without an answer, and a phone
  already refused never sees the ask (`.notDetermined` only). Android cannot tell never-asked from refused-for-good
  before it asks, shows no box at all once refused twice (the web app's notifications can do that), and lets its box
  be closed unanswered. So `PushLogic.afterAsk` reads Android's rationale flag before and after the request: allowed,
  or refused in the box (the flag true after a first refusal, or true before a second), ends it; refused with the flag
  false both times (no box, or none answered) opens the app's notification settings, where the switch is.
- Decided (reversible, Josh may overrule): closing Android's very first box without answering (Back, or a tap outside)
  also opens the notification settings, because Android reports it exactly as it reports no box, and nothing on the
  app's side tells the two apart before the answer (timing the answer would be a guess). The person pressed Turn on
  notifications, so the settings are where that leads. Rejected: doing nothing on that path, because a phone refused
  for good (the web app's notifications can do that before this ask ever shows) would then get a button that does
  nothing. Weakest part: two reviewers read the settings page after a dismissal as pushy for a first-time user. What
  would change it: Josh preferring silence there; the change is one branch in PushLogic.afterAsk.
- A double tap on Turn on notifications launches one request only: a second launch is answered at once with a
  refusal while the first box is up, which would otherwise open the settings over it.
- Known gap, accepted: asked is kept before the box shows, so if the process dies with the box up, or a build closes
  its box unanswered while leaving the flag set, the card is gone and only Android's settings turn notifications on
  (as on the iPhone after any refusal). Rejected:
  keeping the card until a real answer, because a refused-for-good phone would then show a button that does nothing,
  every visit.
- `AgentsScreen`: the card above the list, with the iPhone's words (kosmos#9671) and its two buttons, side by side or
  wrapping onto two lines when they do not fit (a 360dp phone at a larger text size), stacked full width at the largest.
  `rememberNotifyAsk` runs in AgentsHost outside the list's `if`, so Android's answer still lands when a board page or
  another tab covers the list while the box is up.
  `rationaleBefore` is kept across a recreation, so a rotation with the box up does not misread a second refusal.
- Debug only: `src/debug` `AgentsFixtureActivity` draws the Agents list over fixed rows with the real ask, and with
  `--ez notice true` posts one test notice through `PushNotices.show`. It exists because the device check cannot sign
  in (no emulator sign-ins with the review account, Liu Kang m8113).

## The two smaller gaps on the card: not taken here (decided)

- `FirebasePush.stop` is never called. There is no native sign-out path to call it from; building one is a feature
  (where the control lives, what it clears, the web sign-out it must match), not a wiring fix. Rejected: calling it
  from a session-ended hand-back, because a hand-back is not a sign-out and would unregister a phone that is about to
  sign in again.
- Web sign-in never starts push. The native side only knows the coordinator session when the native sign-in saved
  it; after the web sign-in it would have to read the coordinator's session out of the WebView, and no code reads that
  cookie today (the Agents poller reads the Mac's gate cookie, a different credential). Rejected: guessing the cookie
  name, since a wrong guess fails silently.
- Weakest part of this call: both gaps keep a real person's push wrong in some cases (a signed-out phone keeps
  hearing, a web sign-in never hears). What would change my mind: a native sign-out path landing, or the board naming
  its session cookie; either makes the fix a few lines.

## Merge note

The chat slice (chat-8046, #10089) also adds `src/debug/AndroidManifest.xml`; whichever lands second merges the two
`<activity>` entries.

## Verified

- Commit 3d83d3b627: `./gradlew --no-daemon :app:testDebugUnitTest :app:assembleDebug` through tools/queued-heavy.sh,
  exit 0; test XML 317 tests, 0 failures, 0 errors, 0 skipped (317 was the count of `@Test` in app/src/test then).
- The same build on a read-only Android 15 emulator, through the heavy queue: the ask on a fresh install, Android's box
  from its button, the test notice refused before Allow and shown after, the ask gone after Allow and after Not now, no
  crash. Shots and the measured steps in `android/evidence/notifyask-10105/`.
- Commit 16b24b923a: Gradle exit 0, 318 tests, 0 failures, 0 errors, 0 skipped; on the emulator, two refusals in the box
  open no settings, the third tap (no box) and Back on the box open Kosmos's notification settings, Allow grants, no
  crash (the steps are in the evidence README).
- After the iteration 3 fixes: Gradle exit 0, 319 tests, 0 failures, 0 errors, 0 skipped; on a 360dp screen the buttons
  sit side by side at the default text size and wrap at 1.3, no crash (shots in the evidence folder).
- After the iteration 4 fixes: Gradle exit 0, 319 tests, 0 failures, 0 errors, 0 skipped; at text size 1.5 the buttons
  stack full width, no crash.
- After the iteration 5 fixes: Gradle exit 0, 319 tests, 0 failures, 0 errors, 0 skipped; on the emulator two taps sent
  in one shell command left Android's permission box in front (GrantPermissionsActivity), not the settings, no crash.
  Not run: the same double tap on a build without the guard, so the failure it prevents is reasoned from Android's
  behaviour, not seen.
