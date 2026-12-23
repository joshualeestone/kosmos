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
3. A delete that fails (a phone not unlocked since it started) clears `knownEmpty` again, so the next forget() retries:
   `SessionKeychain.remove()` is `delete()` returning whether the item is gone (`delete()` keeps its signature, which the
   SessionStore protocol fixes), and the widget's store uses it.
4. Tests in `ios/LogicTests/widget/main.swift` (which now imports Security to check the numbers against Security's
   names): the once-only forget with a control that a forget after a write reaches the store again, and each status.

## Rejected
- Keeping errSecNotAvailable out of the locked set and only shortening the signed-out retry: a signed-out widget then
  says "Open Kosmos" to someone who is signed in, which is the defect.
- Treating every non-success status as locked: errSecItemNotFound is the real signed-out case, and a missing
  entitlement (an unsigned build) can never recover by waiting.

## Weakest premise
That errSecNotAvailable is in practice transient for a widget extension. Apple documents it as "no keychain is
available", which on iOS is not expected to persist; if it did, the widget would ask every five minutes instead of 30.

Also accepted, from review:
- The locked note says "once this phone is unlocked". For errSecNotAvailable on a phone already unlocked those words are
  slightly off, but still truer than "Open Kosmos" to someone signed in, and the five-minute retry clears it. New copy
  would be a separate call for Josh, not this card.
- A failed delete's main-queue hop is not tied to the forget() that queued it, so a late one can clear the flag after a
  later forget whose delete worked. That only costs one more delete of an item already gone: only forget() sets the
  flag, and every save is queued by a publish() that clears it first, so no team is ever left behind behind a true flag.
- The two one-shot forgets (a fresh install at launch, an account switch) are not retried if their delete fails; the
  first is followed by a signed-out board that forgets on every read, the second by the new account's first write.

## Checks
- `ios/LogicTests/run-widget.sh`: VERDICT PASS, 88 ok. Against copies with a fix removed: both fixes gone FAIL (5); no
  retry after a failed delete FAIL (2); the flag cleared only after a save FAIL (3).
- Every logic suite that compiles SessionKeychain.swift (18, run.sh included at 3456/3456): PASS.
- `xcrun --sdk iphoneos swiftc -typecheck` of KosmosWidget.swift with TeamWidgetLogic.swift: clean; the same on a copy
  with a type error reports it (control). No simulator or Xcode test run (Josh may be using Kosmos).
