# iossignout-9471: a reinstalled iPhone app starts signed out; Settings has a Sign out row

Card: kosmos#9471 (Josh 2026-11-30). iOS keeps keychain items after an app is deleted, so a reinstall opened signed in.

## Change
- ios/Kosmos/SessionKeychain.swift `FreshInstall`: the first launch after an install deletes the session and the Mac's
  session, the two a Sign out forgets. Called first in KosmosApp.init, before anything reads the session.
- "Fresh" is ALL of: no flag of this build, not the mark every build since 2026-10-31 writes at each launch
  (kosmos.agentSortReset7684), and no preferences file. The card's "flag missing" alone is also true on every phone that
  updates, and would sign everyone out once. Splinter agreed 08:47.
- Anything the keychain cannot answer plainly (locked before the first unlock, or any other error) changes nothing.
- A delete that did not take sets no flag. A sign-in sets the flag, so it is never taken for a leftover.
- Settings > Sign out opens the existing native account screen with its Sign out section first.

## Not changed
- The signed-out session that owes an unregister, and the sign-in device key: a Sign out keeps both.
- The old session's push registration: deleting the app retires its push token and permission, so nothing is sent to
  unregister it. The session itself stays valid at Kosmos+ until it expires.

## Weakest premise
That iOS deletes the preferences file with the app. If it did not, a reinstall would open signed in as today.
Known and left: a reinstalled app whose very first process starts before the phone's first unlock settles nothing in that
process, and by its next launch other preferences exist, so it opens signed in. Nobody is signed out by that.

## Review round 1 (opus)
- BLOCKER, taken: ios/tools/ui-sample.sh pins the number of account screen tests (now 4).
- WARNING, taken: only "not found" is absent; the preferences file is a second signal; a sign-in marks the install.
- WARNING, taken: the app init's order and the two items are read from the source (ios.fresh-install-9471.test.js); the
  status mapping is a tested function; the UI check reads the end of the list.
- NITs taken: the comments and this plan's unregister reason.

## Measured on a throwaway simulator (iOS 26.5, 2026-11-30 09:0x; a seed hook in throwaway copies, not in the branch)
| | session after |
|---|---|
| main, reinstalled (control) | still there: the bug |
| this branch over main (an update), twice | still there |
| this branch, reinstalled (two times) | gone |
| this branch, the launch after a sign-in | still there |
So no preferences file exists at a fresh install's first init there. Not measured: a real phone, and the Mac session's
deletion in the app (the seeded one was not valid, so the app dropped it itself; the logic tests cover it).

## Review round 2 (sonnet)
- WARNING (is the preferences file absent at init?): measured above on the simulator. On a phone, TestFlight is the check, and
  a wrong answer there is today's behaviour, not a sign-out. The outcome is logged ([Install]).
- WARNING, not taken: a build whose keychain always errors (unsigned) never runs the one-time sort reset. Such a build has no
  saved sort to forget, and running it would write the mark that a locked launch must not.
- NITs: the plan's title; the UI check sees the screen's end, not the hierarchy.
