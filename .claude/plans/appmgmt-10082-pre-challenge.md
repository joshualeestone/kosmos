---
pre_challenge: passed
method: challenge-loop
branch: appmgmt-10082
diff_hash: 5f0401b2469a70560b9e62a45954eb2e4d64dc0bbb2c78f29a615a2209da3166
validation: tools/test-update-locked-app-4455.sh 89 of 89; ios/LogicTests/run.sh 3135 of 3135 and run-updates.sh 136 of 136; node 333 pass 0 fail 5 skip over engine/update*, server.autoheld-10026, web.update-refused-6149, web.noise2-6533, web.update-settle-win32, server.ios-routes-6838, ios.board-parity-7084 and the tree guards; engine file 9 of 9 after iteration 2; every new check mutation-checked red
subdir_audit: install/, engine/, web/, ios/, tools/ touched; no new Swift file
timestamp: 2026-12-10T08:14:21Z
iterations: 2
converged: true
---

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
