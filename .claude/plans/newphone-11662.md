# newphone-11662: say why a person moved to a new iPhone has to sign in again (kosmos#11662)

## Finished looks like

- On the first launch of a copy restored onto another phone (or onto an erased phone from an unencrypted computer
  backup; an encrypted or iCloud backup onto the same phone brings its sign-ins back, so nothing shows), the sign-in screen's
  email step carries one line saying why the person is signed out and what to do: sign in again, then connect to their
  computer again. It stays until Kosmos+ issues a session on this phone, then never shows again.
- A first install, a reinstall, and an ordinary update on the same phone never show it.
- A locked phone at launch changes nothing and shows nothing.
- The decision (NewPhone.check, NewPhone.shows) is covered by logic tests with controls (same phone, first time, reinstall, locked, a keychain write
  that fails), and a UI test shows the line on the sign-in screen through a DEBUG sample.
- A design shot of that screen (DesignShotsUITests, light only) is kept by the hosted iPhone run, for design review.

## How the app tells a moved copy

Every sign-in is kept in the keychain as AfterFirstUnlockThisDeviceOnly, so it never comes across in a backup, while
UserDefaults does. NewPhone keeps one random mark in both places: a ThisDeviceOnly keychain item (account "phone-mark")
and the same value in UserDefaults. At launch, after FreshInstall.run():

- keychain unreadable (locked), or the sign-in itself unclear: nothing is changed (`locked`).
- no mark in UserDefaults: a first install, a reinstall (iOS deletes UserDefaults with the app), or the first launch of
  this build. Keep the keychain's mark if it has one (a reinstall, or settings that read empty), otherwise write a new
  one; store it in both (`marked`).
- the two marks match: the same phone (`same`).
- a mark in UserDefaults and none, or another, in the keychain: the settings came across without the keychain, so this
  copy was restored onto another phone or an erased one (`moved`). Write a new mark to both and set the note.
- a keychain write that fails sets nothing, so the next launch decides again (`unsaved`).
- a mark the keychain says it holds but cannot read: the mark is left alone (`unreadable`).
- a sign-in already held at launch (a moved copy onto a phone whose old sign-in survived) sets no note and clears an
  old one, so a sign-out weeks later does not show it.

The note clears when a session is issued on the sign-in screen (NewPhone.sessionIssued) and in FreshInstall.signedIn(),
and the sign-in screen
reads it again when it starts over (a sign-out in the same run). Decided: a session issued by Kosmos+ on this phone
answers the note, even if the computer then says no: the person has signed in here, and the next step's own words say
what is wrong.

## Decisions (the card asked for them to be written here)

1. **The note: built.** Words: "Kosmos came across from a backup, but sign-ins stay on the phone they were made on.
   Sign in again here, then connect to your computer again." "From a backup" rather than "a new phone": an erased and
   restored phone takes the same path and is not new.
2. **New-phone help: in the app, the note above is the help**, since a person who sees it has already installed the
   app again. The step before that (install again from TestFlight when that is where the copy came from) has to reach
   a person before they open the app, so it belongs in TestFlight's tester notes or the store listing. Both are public
   text under the owner's name: drafted for Splinter, not published here.
3. **Releasing 1.1 to the App Store: not mine.** A store release is public and needs the owner's yes; routed to
   Splinter with the reasoning on the card.

Not changed: ThisDeviceOnly on every sign-in (the card rules it out; it is a deliberate security choice).

## Known limits

- The first launch of this build on every phone only writes the mark, so a person who moved phones BEFORE updating to
  this build is not told. Only moves after it are caught.
- A copy restored onto a phone that had Kosmos before, whose keychain items survived the app's deletion, reads as moved
  too (the marks differ). When that leftover is still a sign-in, no note is set; when it is not, the note shows, which
  is right: the person is signed out on a phone the settings came from elsewhere.
- "From a backup" is slightly loose for a phone-to-phone transfer (Quick Start); it still reads correctly.
- The sign-in screen's wiring (its first value, the read when a session is issued, the re-read when it starts over) is
  pinned by source reads in ios.fresh-install-9471.test.js, not exercised: the UI tests set the flag through the sample.
- A session issued by Kosmos+ answers the note (decided above), so a sign-in abandoned after that point, or an app
  stopped in that moment, comes back to the email step without it.
- The keychain is read twice at launch (the sign-in and the mark); if either cannot answer (before the first unlock),
  the launch decides nothing.
- The check runs once per launch of the app, like FreshInstall's: a launch in the background before the first unlock
  decides nothing, and the note waits for the next launch, not for the unlock.
- A mark the app can no longer read (never written by this app in practice) stops the check for good on that phone.
- A moved copy whose leftover sign-in is then refused by Kosmos+ reaches the sign-in screen without the note.
- Reasoned, not measured here: an encrypted or iCloud backup restored onto the same phone brings its ThisDeviceOnly
  sign-ins back (so nothing shows there).
- Weakest premise: that UserDefaults comes across in a restore. Apple documents app data in backups; a transfer that
  carries no app data at all leaves no mark, reads as a first install, and shows no note (the plain first start, as
  today).
