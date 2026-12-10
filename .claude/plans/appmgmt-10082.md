# appmgmt-10082: kosmos#10082 items 2 and 3

## Finished means

- When macOS App Management refuses an update's lift on a marked app bundle (com.apple.macl), the installer prints
  what it is and the Terminal way out, and records why=appmanagement for the board.
- The board's page says the same, and says Kosmos will not try again on its own.
- The board starts no automatic install while that record is there; a swap that goes through removes the record and
  lifts the hold. The Update button is not held.

## Decisions (written on the card too)

- Item 2, naming it: built. Item 2, setting the marked bundle aside by a rename: rejected. The aside copy could never
  be removed by the board; the rename was never measured under the board's own node, and a shell on this Mac is
  allowed by App Management (measured: a lift, a create and a removal on a marked scratch copy all succeeded), so it
  cannot be measured here.
- Item 3: hold on the record, not on a counter. The record is written by the refusal and removed by the next swap
  that goes through, which is exactly the life of the condition.
- Page words point at "the line you installed Kosmos with", not the site: on a staging board the site's line installs
  prod (the slip made on Mortals on 12-05).

## Files

- install/setup.sh: detection after the permissions search (Darwin only, xattr from PATH), and the advice.
- engine/update.js: updateRefused accepts appmanagement; autoGatesBesidesOwner holds on it.
- web/index.html: updateRefusedText sentence.
- Tests: tools/test-update-locked-app-4455.sh APPMGMT arms (stubbed uname, chmod, xattr; control unmarked; outside
  the bundle), engine/update-appmgmt-10082.test.js, web.update-refused-6149.test.js.

## Validation so far

- test-update-locked-app-4455.sh 82 of 82; with the detection removed, 3 APPMGMT arms go red.
- Engine: the new file plus 6149, 9915 and 9560, 39 of 39; with the hold removed, 2 of 5 go red.
- Page tests 26 of 26. Tree guards 28 of 28. Browser-check gate passes on the trailer.
