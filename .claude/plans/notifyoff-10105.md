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
- `PushLogic.tapAllow(...)`: the order of a tap's steps (open settings and mark asked only if a page opened; or mark
  asked, then the box), unit-tested with recording lambdas, so the host only supplies the Android calls.
- `AgentsHost.rememberNotifyAsk`: reads the switch through NotificationManagerCompat. When `allow` says
  OPEN_SETTINGS, Turn on notifications opens the settings page (falling back to app details if the first cannot
  open) and marks asked only if a page opened, so a failed open leaves the card. The box path is unchanged.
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
  the same one the 33+ path already opens and was device-checked under #10129 for API 33 and up; the API 24-25
  app-details page and the below-33 path are not device-checked.
- Not covered: a person who blocks only the app's notification channel (API 26+). Neither this ask nor
  PushNotices.show reads channel state; outside this change.

## Verified
- Gradle testDebugUnitTest + assembleDebug through queued-heavy, counted from the result XML: 542 tests, 0 failures
  at 49b7754c2a (the first commit); 543 tests, 0 failures, 0 errors, 0 skipped at 5f865e793f (adds the settings-page
  test). Base android-shell-8046 f3c711bf0b. If the base moves before merge, check these with git merge-base
  --is-ancestor and run again.
