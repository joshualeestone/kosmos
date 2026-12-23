# widgetfix-11785: two iPhone widget follow-ups from #11660's review

Card kosmos#11785 (Mona Lisa, claimed 12-23). Items 1 and 2 of the three warnings #11660's review carried forward; item 3
(the keychain group's scope) is kosmos-relay#1131, private.

## Finished looks like
A signed-out or refused board deletes the widget's team and reloads the widget once, not on every 5-second read; and a
keychain that cannot be read for now (errSecNotAvailable) shows the widget's locked note, asked again in five minutes,
instead of "Open Kosmos" for up to half an hour. Each is a rule in ios/LogicTests/widget that fails without the change.

## Change
1. `ios/Kosmos/WidgetSnapshot.swift`: `knownEmpty`, main thread only. `forget()` sets it and, when it is already set,
   returns after clearing `lastWritten` and counting the forget, so nothing reaches the store. `publish()` clears it as
   soon as it decides to write (or check) a team. False at launch, so a launch's first forget() always deletes.
2. `ios/KosmosWidget/TeamWidgetLogic.swift`: `TeamWidget.shown(status:text:)` and `lockedStatuses`
   (errSecInteractionNotAllowed -25308, errSecNotAvailable -25291) as numbers, so the file still needs no Security.
   `KosmosWidget.swift`'s `read()` now passes the read's status and text to it; the String?? `kept()` is folded in.
3. Tests in `ios/LogicTests/widget/main.swift` (which now imports Security to check the numbers against Security's
   names): the once-only forget with a control that a forget after a write reaches the store again, and each status.

## Rejected
- Keeping errSecNotAvailable out of the locked set and only shortening the signed-out retry: a signed-out widget then
  says "Open Kosmos" to someone who is signed in, which is the defect.
- Treating every non-success status as locked: errSecItemNotFound is the real signed-out case, and a missing
  entitlement (an unsigned build) can never recover by waiting.

## Weakest premise
That errSecNotAvailable is in practice transient for a widget extension. Apple documents it as "no keychain is
available", which on iOS is not expected to persist; if it did, the widget would ask every five minutes instead of 30.

## Checks
- `ios/LogicTests/run-widget.sh`: VERDICT PASS, 84 ok. Against a copy with both fixes removed: FAIL (5), each a new rule.
- `xcrun --sdk iphoneos swiftc -typecheck` of KosmosWidget.swift with TeamWidgetLogic.swift: clean; the same on a copy
  with a type error reports it (control). No simulator or Xcode test run (Josh may be using Kosmos).
