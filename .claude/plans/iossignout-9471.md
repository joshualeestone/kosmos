# iossignout-9471: a reinstalled iPhone app starts signed out; Sign out is one tap from Settings

Card: kosmos#9471 (Josh 2026-11-30). iOS keeps keychain items after an app is deleted, so a reinstall opened signed in.

## Change
- ios/Kosmos/SessionKeychain.swift `FreshInstall`: the first launch after an install deletes the session and the Mac's
  session, the two a Sign out forgets. Called first in KosmosApp.init, before anything reads the session.
- "Fresh" is: no flag of this build AND not the mark every build since 2026-10-31 writes at each launch
  (kosmos.agentSortReset7684). The card's "flag missing" alone is also true on every phone that updates, and would sign
  everyone out once. Splinter agreed 08:47.
- A launch before the first unlock (UserDefaults reads empty) changes nothing and writes no mark.
- A delete that did not take sets no flag or mark, so the next launch tries again.
- Settings > Sign out opens the existing native account screen with its Sign out section first.

## Not changed
- The signed-out session that owes an unregister, and the sign-in device key: a Sign out keeps both.
- Kosmos+ is not told (nothing to send it with before launch): the old session ends on its own schedule there.

## Weakest premise
That iOS deletes UserDefaults with the app (documented) and that the phone in hand ran a build since 10-31 before updating.
A phone last opened on an older build is signed out once at the update.
