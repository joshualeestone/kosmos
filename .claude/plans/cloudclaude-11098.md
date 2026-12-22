# cloudclaude-11098: a Kosmos+ Cloud computer installs Claude Code without the download question

Card: kosmos#11098 item (3) (Mona Lisa's open list, issuecomment-7967649470). Decision on the card: issuecomment-7968118686.

## What changes
- server.js, POST /api/connect/start: `requireInstallConfirm` is `!cloudMachine.isCloudMachine()`, read per request,
  in all three `connect.start` calls (it was `true`). Off a cloud computer nothing changes.
- web/index.html, the page's two entries into /api/connect/start, each asking only off a cloud computer (`onCloudMachine()`,
  the page's stamp of the same latch, called in the file's guarded form): first-run Connect (frConnectStart) and Settings,
  Accounts, "Start the sign-in" (the acct-add click). Both then reach the server unconfirmed; FR_CONN_CONFIRMED still
  means a person pressed Confirm. A stale page is safe either way: a `needsInstallConfirm` answer reopens the confirm.
- engine/cloudmachine.js: its header lists what a wrong "yes" from the latch now also does.

## Rejected
- Claude Code on the image (cloud-init or the installer's cloud block): a third-party binary in the signed first boot
  needs its own pin, every box boots slower, only new boxes get it, and Claude Code updates itself anyway.
- A reworded question for a cloud computer: still a question with nothing to decide.

## Tests
- server.confirmstale-1574.test.js: an unconfirmed start on a cloud computer is not refused; CONTROL, the same request
  with the latch answering false is refused.
- web.connect-confirm.test.js: the entry's gate run with each answer: asks off a cloud computer, not on one, not when
  nothing is to install.
- web.accounts-add.test.js: the acct-add gate run the same way (review 1 found this second entry still asking).
- docs/browser-checks/render-cloud-claude-11098.js (gated.txt): the real page over file://, stamped cloud and (CONTROL)
  Mac, runs both entries with the POSTing workers replaced by recorders: cloud starts both unconfirmed, Mac asks at
  both. Red on cloud when both gates are reverted.
- Perturbations, each red: the server always requiring the confirm; never requiring it; the page always asking; the
  page asking only on a cloud computer; the acct-add button always asking.

## Review
- Round 1 (sonnet): BLOCKER, the Accounts "Start the sign-in" button still asked on a cloud computer; fixed, with its
  test and the browser check. WARNING: the bare onCloudMachine() call; now the file's guarded form.
- Round 2 (opus): WARNING, engine/connect.js said the route always opts in; now names the cloud exception. NITs: two
  acct-add comments, the test's revert message, the README row's wording; all fixed.

## Weakest premise
That a cloud buyer never wants to decline the install. It happens only on their press of Claude's Connect, so someone
who uses only ChatGPT never gets it. A wrong "yes" from the latch (a Linux board carrying `hosted` that is not ours)
installs on that press without asking.
