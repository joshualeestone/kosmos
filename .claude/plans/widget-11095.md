# widget-11095: the iPhone Home Screen Team widget (kosmos#11095)

## Decision (Mona Lisa, 2026-12-21, under the no-parking ruling)

Build the Team dashboard widget first, small and medium, as drawn in the 12-14 mock-ups. Large and the
tap-to-answer inbox widget come later. Recorded on the card (comment of 2026-12-21).

- Read-only: a tap opens Kosmos; nothing is answered from the Home Screen.
- Rejected for now: the inbox widget (answering from the Home Screen needs interactive intents and an
  answer path outside the app's sign-in), and building both at once.
- Weakest premise: that the widget can read the app's state without a second sign-in. Resolved by the
  design below (the shared keychain group the notice extension already uses).

## Design

- The app writes a small JSON team (`WidgetSnapshot`, version 1) into the shared keychain group on every
  board read, through a closure hook `BoardClient.teamShown` set at launch (a closure so the 18 logic test
  runners that compile BoardClient.swift need no new file). Written when the count or agents changed, and again once the kept team is 15 minutes old, so its "As of" time stays current.
  12-22 (#11660 kept going red on iPhone UI tests on this branch only): the comparison stays on the main thread; the
  keychain load, save, delete and the widget reload run on one serial utility queue (WidgetSnapshot.writer), through an
  injectable Store that ios/LogicTests/widget runs publish and forget against. A first read that finds the same team
  kept takes the kept team's time, so the 15 minutes count from what the widget shows. A save that fails is tried
  again only when the team changes or 15 minutes pass, not on every read.
  Measured after, 12-22 22:40: that work cannot have turned the UI tests red. The sample-board UI tests
  (KOSMOS_SAMPLE_AGENTS=1) fill the board in start() and never reach refresh(), the only caller of publish. The
  branch's tests ran at 0.95x main's time over the same 42 tests (no systemic slowness from the embedded widget), and
  other branches' red runs in the same week failed one different UI test each (DesignShots, AIPolicies, Marketplace,
  RoomList). Read: the reds are the suite's flakiness, with this branch unlucky (2 of 5 runs, about 1 in 20 by
  chance). The move stays because a real phone does read the board every 5 s.
- Accepted: a board read already in flight at a Sign out can write the old team back for one run-loop turn, until
  BoardClient.forget's forgetToday clears it. Weakest premise: that the forget follows within that turn.
- Forgotten on: a board forget with clearIcon (another account or computer), a refusal of this iPhone (403), a Sign out
  (`PushNotificationManager.take` calls `WidgetSnapshot.forget`), and a fresh install at its first launch (FreshInstall items; see the known gap below).
- New target KosmosWidget (`<bundle>.widget`), embedded beside KosmosNotice, deployment 16.0,
  containerBackground on 17+. No App Group: a keychain group with the team prefix needs no portal capability.
- Pictures are initials circles in v1 (a keychain item is no place for images). Portraits are a follow-up.
- Signing: `KOSMOS_IOS_WIDGET_PROFILE` (archive.sh, export-options.sh), adopt-archive.sh signs the widget
  and sets its KosmosSharedKeychainGroup, check-ipa-entitlements.sh refuses a store build whose widget is
  missing, development-signed, misnamed or without the group. PigeonPete registers the App ID and the
  "Kosmos Widget App Store" profile when this PR is near green (m17587).

## Before merge

- **Done 2026-12-21 23:55 (PigeonPete):** `<team>.io.kosmos.app.widget` is registered and the "Kosmos Widget
  App Store" profile is installed on the signing Mac (checked 12-22, in both profile folders). It was the merge condition: From this commit, hand signing and `--from-archive` refuse without
  `KOSMOS_IOS_WIDGET_PROFILE`, so merging first would stop the next TestFlight cut. An archive built from a commit
  before this one is still signed from a checkout of that commit (the README's rule), so it is unaffected.

## Privacy and staleness

- On a locked phone (redactionReasons contains .privacy) the rows show names and dots only, and VoiceOver says
  names and states, never what an agent is doing or why it waits. The count stays: it says nothing private.
- The widget learns of a sign-out when the app reloads it (every forget path does) or at its half-hourly backstop read.
- A team older than an hour shows its count grey with its time and drops the agents' lines (it may outlive the
  session it came from, as after a session that expires while the app is closed; an open app that reads a 401 forgets it); the gallery's sample is stamped when drawn.

- Known gap, accepted: iOS keeps keychain items when the app is deleted, and only the app can tell a fresh install
  (FreshInstall at its first launch). Between a reinstall and the first open, the widget can show the last
  install's team on the same phone: names and count, no lines once it is an hour old. The widget has no way to
  tell; an App Group could, and that is a portal change this card avoids.
- Names and the count show on a locked phone by choice; only the lines are private.
- Lines are kept only for the rows the medium widget shows (WidgetSnapshot.linesKept == TeamWidget.shownInMedium,
  checked in ios/LogicTests/widget); agents past them are kept by name and state only. A failed save is logged.
- Written at once when the count, a name or a state changes; a change only to an agent's line at most once a minute
  (WidgetSnapshot.onlyLines), so a busy board does not write and reload the widget on every 5 s read.
- Accepted, Mona Lisa 12-22: the widget holds the whole shared keychain group, which also keeps `mac-session` (the
  Notification Service Extension already holds the same group). The widget's code reads only `widget-team`. Weakest
  premise: that the widget never gains code reading another account. The fix if it matters is a widget-only group
  (`<team>.<bundle>.widget`) held by the app and the widget, with check-ipa-entitlements.sh taught it.
- Accepted for v1: any keychain read error other than "locked" (a mis-signed build missing the shared group) reads as
  nothing kept, so the widget asks the person to open Kosmos. The store build cannot reach that state, because
  check-ipa-entitlements.sh refuses an app whose first keychain group is not the shared one; a TestFlight or ad hoc
  build signed another way could.

## Checks

- `ios/LogicTests/run-widget.sh` (writer with reader), CI step "Widget logic tests".
- `ios/tools/test-check-ipa-entitlements.sh`, `ios/tools/test-archive-config.sh`.
- `ios.fresh-install-9471.test.js`, `ios.privacy-manifest-7352.test.js` updated for the third item and target.
- CI archive step asserts `KosmosWidget.appex` carries `io.kosmos.app.widget`.
- Not seen yet: the widget on a real phone. No simulator on the fleet Mac while Josh is active; seen on the
  first TestFlight build that carries it.
