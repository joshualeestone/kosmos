# cloudufail-9925: a Cloud board tells its owner when the nightly update did not finish

Card: kosmos#9925.

## Problem
When the Cloud nightly update fails after the pause, the board comes back on the old version and says nothing: the owner sees no sign that an update was tried and did not take.

## Change
- web/index.html: a note in the update slot ("The last update did not finish") when the board's last attempt failed, with "press Update" only when the board offers the button (not on a Linux manual offer). No version in the headline. An abort marker newer than the failed attempt (one second of slack) shows its own note instead; an older one no longer hides the failure.
- engine/update.js lastAttemptView: a record read from install.status, and a press that failed with its own status, is replaced when the file holds a different start, so a nightly that stops with 96 or 97 without restarting the board shows the new night, not the old one. Only tagged records are replaced; no stamps are compared.
- Tests: engine/update-statusreread-9925.test.js (7), web.cloud-update-failed-9925.test.js (the wiring pin), docs/browser-checks/render-cloud-update-failed-9925.js (32 assertions).

## Left, with reasons (card comments 7423335130, 7423927968)
- A failure seeded at boot shows during the next night's run, until its restart; the words stay true.
- On Cloud a port-check stop at the pause writes no abort marker, so this note shows instead of the abort note; its words are true for that stop.
- A refusal or spawn error with no code also reads "did not finish".
