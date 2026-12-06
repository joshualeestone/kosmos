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
- `AgentsHost.rememberNotifyAsk`: reads the switch through NotificationManagerCompat; Turn on notifications marks
  asked (card leaves for good, as after the box) and opens the app's notification settings when `allow` says so.
- Docs: NotifyAsk KDoc, android/evidence/notifyask-10105/README.md's below-33 line.

## Done when
- PushLogicTest pins the switch-off and no-box cases; the full Gradle unit suite and assembleDebug pass through the
  queue.
- PR open into android-shell-8046 with that tally, Liu Kang told.

## Decided
- Card leaves after one tap below 33 even if the person comes back with the switch still off: same as 33+, where
  `asked` is kept before the box. Rejected: re-offering it, which would nag; what would change my mind is a ruling
  that the card should stay until notices are on.
- Weakest part: no device run. There is no API 32 or older AVD on this box (only 34 and 35), and on 33+ the
  "allowed but switched off" state cannot be reached (the switch takes the permission away). The settings intent is
  the same one the 33+ path already opens and was device-checked under #10129.

## Verified
- 2026-12-06 12:03, through queued-heavy at f3c711bf0b plus this change (uncommitted then, same bytes as the first commit): Gradle testDebugUnitTest + assembleDebug, 542 tests, 0 failures, 0 errors, 0 skipped (result XML count; 540 on the base plus the 2 new PushLogicTest cases, both present in the XML).
