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

#### Iteration 1

Fresh reviewer (opus). No blockers; five SHOULD-FIX, three NITs.

- [SHOULD-FIX] A stale appmanagement record held automatic updates forever (only the swap removes it). FIXED: engine
  appManagementHold() holds only while the refused path exists and was born at or before the record (birth time; a
  chmod does not move it). Tests: the refused copy gone, and a record older than the copy, each do not hold; mutation
  of the birth-time line turns the second red.
- [SHOULD-FIX] Another account's folder inside a marked bundle was misnamed and then held. FIXED: appmanagement only when
  this account owns the stuck path (find -maxdepth 0 -user). Arm with a stand-in id; mutation turns it red.
- [SHOULD-FIX] Nothing visible said automatic updates were paused. FIXED: autoHeldHere returns a sentence during the hold,
  which the web and iPhone switch captions already show (heldHere). Test in the engine file.
- [SHOULD-FIX] The iPhone showed no reason. FIXED: UpdatesLogic.refused case "appmanagement", with a logic test that its
  words equal the page's updateRefusedText.
- [SHOULD-FIX] A writable marked bundle passed the lift and the swap half-removed the app. FIXED: on Darwin a marked
  bundle with nothing stuck gets one write probe in Contents before any removal; a refused probe is appmanagement.
  Arm (chmod that does nothing) plus a control that takes the write; mutation turns it red.
- [NIT] xattr from PATH. FIXED: /usr/bin/xattr, KOSMOS_TEST_XATTR for the test.
- [NIT] More arms. Added: deep inside the bundle. Not added: a swap removing the record (the swap is outside the
  block the test drives; the engine side of that lift is tested).
- [NIT] .pkg installs have no "line". Kept: the page words still say to install from Terminal; noted on the card.

Validation: 4455 test 89 of 89; iPhone updates 136 of 136 and run.sh 3135 of 3135; node 333 pass, 0 fail, 5 skip over
every engine/update* file, the 10026, 6149, 6533, win32-settle, iOS routes and parity files, and the tree guards.

#### Iteration 2

Fresh reviewer (sonnet). No blockers, no SHOULD-FIX. Converged.

- [NIT] The write probe's removal is best-effort: an installer killed between create and remove leaves a file in the
  bundle. Kept: a swap that goes through replaces the whole bundle, and a mktemp elsewhere would not test the bundle.
- [NIT] A marked bundle this account owns, stuck for another reason (a read-only volume), is named appmanagement.
  Kept: a permissions failure inside an owned bundle is almost always App Management; the hold ends with a reinstall.
- [NIT] Held on purpose: a replacement that keeps the old birth time (a restore), and a clock stepped back after the
  refusal. Both keep automatic updates off only; the Update button is not held.
- [NIT] The caption shows with the switch off too. Kept: the sentence is still true then.
- [NIT] Coverage: ADDED an engine test where the record names a folder deep inside the bundle (holds). The 1 s
  boundary and a bundle with no Contents are not tested (the code skips the probe there).
