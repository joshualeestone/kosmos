# widgetgroup-1131: the Home Screen widget gets a keychain group of its own

Card kosmos-relay#1131 (private; Mona Lisa). Item 3 of the follow-ups from kosmos#11660's review.

## Finished looks like
A store build's widget is entitled to `<team>.<bundle>.widget` and no other keychain group;
the app holds both and keeps the widget's team in the new group; check-ipa-entitlements.sh refuses any build that is
not laid out that way; an update from a build that kept the team in the shared group deletes that copy and writes it
again where the widget reads it, at the app's first read of the board.

## Change
- Entitlements: the app holds `.shared` (still first, so the default group is unchanged) and `.widget`; the widget
  holds `.widget` only. Info.plists: the app and the widget name it as `KosmosWidgetKeychainGroup`.
- `SessionKeychain`: a `Place` (own, shared, widget) chosen by a pure `groups(_:shared:widget:)`; the widget's store
  records the shared group as where an earlier build kept it. The widget's store reads its own group only; once that
  read has answered (the team, or "not found": `dropsFormer`, tested), the copy in the shared group is deleted, not
  moved, so with nothing kept WidgetSnapshot's first read writes and reloads the widget. Each successful `save()`
  deletes it there too. The widget's store never falls back to writing with no group.
- `check-ipa-entitlements.sh` refuses a widget holding any group but its own (the shared one and the app's own named).
- `TeamWidget.widgetGroupKey` replaces `sharedGroupKey` in the widget.
- `check-ipa-entitlements.sh`, `adopt-archive.sh` and both their tests know the new group; README updated.

## Rejected
- Moving the old copy into the new group (as kosmos#6487 did): the team is then the same as kept, so WidgetSnapshot
  writes nothing and does not reload the widget, which keeps saying to open Kosmos until its 30-minute backstop.
- An App Group: needs a portal capability and a profile change; the team's profiles already allow `<team>.*` groups
  (read from build 96's embedded profiles: `6563JLN5HF.*`).

## Weakest premise
That the profiles a real cut uses allow the new group. Measured on build 96's two embedded profiles only; if a profile
were regenerated with explicit groups, hand signing would refuse it, which is loud, not silent.

## Accepted residual
- Between the update and the first time the app reads the board, the widget finds nothing in its group and says to
  open Kosmos. Opening Kosmos fixes it within one read.
- A signed build whose Info.plist names no widget group keeps the team with no group, in the default (shared) group,
  where its widget cannot read it, and deletes nothing there: the earlier place is recorded only when the widget's own
  group is usable (a rule in LogicTests). The IPA check refuses such a build before upload.
- A locked phone or any other answer from the widget's group leaves the old copy, and the next successful save deletes it.
- A downgrade to a build before this one leaves the team in the widget's group, which that build cannot reach, so its
  sign-out leaves that copy (a team's names and states, never a session). After the next update, the first launch with
  no sign-in held forgets it (`WidgetSnapshot.forgetsAtLaunch`, tested); signed in, the next read of the board writes
  over it.
- The delete of an earlier build's copy never retires: one keychain call per launch's first read and per save. Kept,
  because a flag that retired it would need its own reset after a downgrade, and the call is cheap.

- The update path (empty widget group, the old copy deleted, the first read writing and reloading) is reasoned from
  WidgetSnapshot.publish, not measured: nothing here runs load() against a real keychain. It logs
  "[Keychain] widget-team: deleted the copy an earlier build kept in the shared group" so an update on a phone can show
  it. The card closes only when an iPhone build with it is seen to refill the widget after an update.

## Checks
- test-check-ipa-entitlements.sh: PASS, with new refusals (app without the group, app plist unnamed, widget also holding
  the shared group, widget on the old layout). The real build 96 IPA: refused by the new check, passed by the old one.
- test-archive-config.sh: PASS (92), including a widget archive on the old layout refused.
- run-widget.sh: PASS; a copy that keeps the team in the shared group fails 2 rules. All 18 suites compiling
  SessionKeychain.swift: PASS. Widget iPhone type-check: clean.
- Not run: no simulator, device, or real archive.
