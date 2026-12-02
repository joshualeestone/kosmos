# webdelete-9725: the iPhone app deletes nothing; Delete Account opens the Kosmos+ website

Card: kosmos#9725. Angel, 2026-12-02. Aim: build 82.

## Why

Josh, 12-02 15:21: deleting an account from the phone is too dangerous; people should do it on the Kosmos+ website.
App Review 5.1.1(v) still needs an entry inside the app once it creates accounts (build 79, #9615), and allows that entry
to send people to a website to finish. Josh, 15:22: the row goes at the very bottom of Settings, keeps the words "Delete
Account", and carries the open-outside icon.

## Finished looks like

- Settings' last section is one row, "Delete Account" (danger colour) with the open-outside icon
  (arrow.up.forward.square), and the footer "Opens the Kosmos+ website, where you confirm with a code we email you."
- Tapping it opens <coordinator>/delete-account (login.kosmosplus.com/delete-account, measured serving the delete
  flow) in Safari through openURL. Nothing is deleted or signed out in the app.
- The in-app flow is removed: DeleteAccountView.swift, DeleteAccountLogic.swift, their LogicTests suite, its runner and its
  CI step. The Account section keeps the account screen and Sign out.
- Tests:
  - DeleteAccountUITests (2): the row is below About, reads Delete Account, and tapping it brings Safari to the front;
    back from Safari, the app is on the same Settings with its rows. A sample run has no real session, so "deletes
    nothing" rests on the source test below (no delete code, no delete route), not on this UI test.
  - Settings LogicTests: the URL is the host root's /delete-account.
  - ios.delete-web-9725.test.js: the row is the List's last section, opens the website with the icon, and the app has
    no delete screen and calls no /v1/account/delete route. Controls: the removed file put back fails it; About moved
    below the row fails it.
- App Review notes (ios/store/listing.md) say where deletion is; ios/store/README.md item 1 is updated.

## Decided

- Removed the native flow outright rather than hiding it: Josh does not want deletion on the phone, and dead code
  that can delete an account is the riskier thing to keep.
- Safari, not an in-app web view: Josh's words are "launches you out to the Kosmos Plus site", and the icon says the same.
- Rejected: renaming the row to say "website" (Josh kept "Delete Account"); the footer and icon say where it goes.

## Weakest premise

That the App Review notes entered in App Store Connect get updated from listing.md before the next submission: the repo
file changes nothing in App Store Connect by itself. The PR says so.
