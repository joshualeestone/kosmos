# notifyoff-10105: the notification ask sees the app's own switch

Addresses #10105. Base: android-shell-8046 at f3c711bf0b (code 6's frozen tip; Liu Kang m8399). PR into
android-shell-8046, merged after code 6 is uploaded.

## Why
Raiden's [NIT] on #10129: `PushLogic.granted` read only POST_NOTIFICATIONS. Below API 33 that permission is there
from install, so a person who switched the app's notifications off in Android's settings read as granted: the card
was never offered and pushes stayed silent (PushNotices.show already refuses when areNotificationsEnabled is false).

## Change
- `PushLogic.granted(sdkInt, permissionGranted, appSwitchOn)`: the app switch (areNotificationsEnabled) must be on,
  and from 33 the permission allowed.
- `PushLogic.allow(sdkInt, permissionGranted)`: ASK (Android's box) only from 33 with the permission not allowed;
  otherwise OPEN_SETTINGS (below 33 there is no box; allowed with the switch off, a request changes nothing).
- `PushLogic.settingsPage(sdkInt)`: the app's notification page from API 26, its app-details page below (minSdk 24;
  ACTION_APP_NOTIFICATION_SETTINGS and EXTRA_APP_PACKAGE are API 26).
- `PushLogic.afterAsk(..., noticesOn)` (required, so no caller can forget it): allowed in the box while the app's
  switch is still off also opens the settings.
- `PushLogic.tapAllow(...)`: nothing when notices are already on (noticesOn); otherwise the order of a tap's steps
  (with no box only the settings open, nothing is marked; with a box, marked asked, then the box), unit-tested with
  recording lambdas, so the host only supplies the Android calls.
- `PushLogic.afterAnswer(result, unmarkAsked, openSettings)` and `NotifyAskStore.clearAsked()`: a box that settled
  nothing unmarks the ask before the settings open (recording-lambda and store tests).
- `PushNotices.openSettings(context, sdkInt, start)`: the page choice and the fallback, Robolectric-tested through an
  injected start (PushNoticesTest), at the cached API 36 runtime with sdkInt passed in.
- `AgentsHost.rememberNotifyAsk`: reads the switch through NotificationManagerCompat (again at each tap, since a
  settings window beside the app in split screen brings no ON_START) and wires tapAllow to the store,
  PushNotices.openSettings and Android's box. A second tap within a second of the last (PushLogic.repeatTap) is dropped,
  since the settings path does not mark asked and the `asked` guard does not cover it. Not tied to the lifecycle, so
  split-screen (Kosmos never stopped) cannot leave the button dead. The rest of the host glue (lambdas wiring the
  store, the launcher and PushNotices) has no test of its own; reasoned, not measured.
- Docs: NotifyAsk KDoc, android/evidence/notifyask-10105/README.md's below-33 line.

## Done when
- PushLogicTest pins the switch-off and no-box cases; the full Gradle unit suite and assembleDebug pass through the
  queue.
- PR open into android-shell-8046 with that tally, Liu Kang told.

## Decided
- With no box (below 33, or allowed with the switch off) a tap opens the settings and does NOT mark the ask asked, so
  the card stays until notices are on or the person says Not now. Rejected: marking asked when a page opened (the
  first version): below 33 nothing was asked, so a person who backed out of settings would lose the card with
  notices still off (raised by three blind reviews). The box path keeps marking asked first, because Android stops
  showing its box after two refusals, and `PushLogic.afterAnswer` unmarks it when the box settled nothing (no box
  shown, closed unanswered, or allowed with the switch still off): on 33+ a person refused for good earlier (through
  the web app, say) gets no box, and backing out of the settings would otherwise lose the card the same way (review
  iteration 15). Each later tap for that person launches a request Android refuses at once, then opens the settings.
  What would change my mind: a ruling that the card must never show twice.
- A person who answered in Android's box (asked kept) and later switches the app's notifications off is not
  offered the card again: `asked` is permanent, the rule #10129 shipped for 33+. This change only covers a person who
  was never asked (below 33, where there was no box). Rejected: clearing `asked` when notices go off, which would
  re-offer a box Android may refuse to show. What would change my mind: a ruling that the card should come back.
- Weakest part: no device run. There is no API 32 or older AVD on this box (only 34 and 35), and on 33+ the
  "allowed but switched off" state is expected to be unreachable (turning the switch off should take the permission
  away; reasoned, not measured). The settings intent is
  the same one the 33+ path already opens and was device-checked under #10129 for API 33 and up; the API 24-25
  app-details page and the below-33 path are not device-checked.
- `lastTapAt` is `rememberSaveable { mutableLongStateOf(0L) }`, saved across a recreation so a rotation between two
  taps cannot open the settings twice: Compose runtime 1.7.3 (BOM 2024.09.03) creates it as
  ParcelableSnapshotMutableLongState (javap of ActualAndroid_androidKt.createSnapshotMutableLongState), which the
  saved-state registry can keep. Not rotated on a device.
- A person refused once before (through the web app, say) who closes Android's box without answering: both rationale
  reads are true, `afterAsk` reads it as an answer (as #10129 shipped), the ask stays marked and the card does not
  come back. Accepted as #10129 shipped it: reading that close as no answer would also bring the card back after a
  deliberate dismissal of the box, a behaviour change for 33+ outside this card. What would change my mind: a
  ruling that a closed box should never count as the one ask.
- Not covered: a person who blocks only the app's notification channel (API 26+). Neither this ask nor
  PushNotices.show reads channel state; outside this change.

## Verified
- Gradle testDebugUnitTest + assembleDebug through queued-heavy, counted from the result XML, base android-shell-8046
  f3c711bf0b. Each run below is at the named commit; commits after the last run change only this
  plan.
- f3639cc43c: 545 tests, 0 failures, 0 errors, 0 skipped (12:19 CST).
- 11b4307add: 545 tests, 0 failures, 0 errors, 0 skipped (12:21 CST).
- 93c8b41bc2: 546 tests, 0 failures, 0 errors, 0 skipped (12:23 CST).
- 473ed4cdd6: 546 tests, 0 failures, 0 errors, 0 skipped (12:26 CST), then on the read-only API 35 emulator (5590,
  debug AgentsFixtureActivity, fresh install): Turn on notifications showed Android's box; Allow left
  POST_NOTIFICATIONS granted=true with the app back in front (no settings page opened over the grant: the switch read
  on right after the answer) and the card gone; FATAL=0. Not checked there: below 33, and the 24-25 details page.
- 4211ae463a: 546 tests, 0 failures, 0 errors, 0 skipped (12:29 CST); the same API 35 Allow check again: box shown,
  granted=true after Allow, app back in front, card gone, FATAL=0.
- 0310cef578: 546 tests, 0 failures, 0 errors, 0 skipped (12:47 CST); API 35 Allow check again: granted=true after
  Allow, app back in front, card gone, FATAL=0.
- 3e1c7716cf: 546 tests, 0 failures, 0 errors, 0 skipped (13:05 CST); KDoc and a lint suppression only, so no
  emulator run.
- 645d4802d7: 548 tests, 0 failures, 0 errors, 0 skipped (13:15 CST); API 35 Allow check again (granted=true, card
  gone, FATAL=0), and the refused-for-good path (`pm revoke` plus the USER_FIXED flag, fresh install): Turn on
  notifications opened Settings' AppNotificationSettingsActivity with no box; Back returned to the app with the card
  still drawn, and still drawn after a relaunch; FATAL=0.
- 1430755cda: 548 tests, 0 failures, 0 errors, 0 skipped (13:17 CST); a KDoc line and this plan since the
  device checks at 645d4802d7.
- ddd2991ffb: 548 tests, 0 failures, 0 errors, 0 skipped (13:22 CST); API 35 Allow (granted=true, card gone) and
  refused-for-good (settings opened with the new extras, card still drawn after Back and after a relaunch); FATAL=0.
- 351626b19d (final validation): 548 tests, 0 failures, 0 errors, 0 skipped (13:24 CST), 548 = the `@Test` count in
  app/src/test; comments only since the device checks at ddd2991ffb.
