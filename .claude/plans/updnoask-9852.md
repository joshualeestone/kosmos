# updnoask-9852: updating is never asked again from a remote session (kosmos#9852, part 1)

Josh, 2026-12-03 9:10 PM CST, after 0.8.44 reached prod: "why do we require a text 2fa to update the app". 9:12 PM:
"i dont see a risk in remote updating the app.. if anything it potentially fixes security bugs".

## The call

`POST /api/update` and `POST /api/update/check` leave `REMOTE_STEP_UP_EXACT` in `server.js`. No remote session is
asked for a second step, or a fresh sign-in, to update: a window from another of the person's computers, a stale
full sign-in, a cloud machine.

The check route goes with it because, with automatic updates on (the default), a check can start an install
(#5084): asking for a code to "check" while the install is free would be the same ask by another door.

## What stays gated, and why

- `POST /api/update/rollback`: going back a version can undo a security fix, which is the opposite of the reason
  he gave.
- `PUT /api/autoupdate`: switching automatic updates off keeps a computer on an old build.
- `POST /api/update/old-builds/remove`: it deletes.

These three are part 2 of the card (one ask that then holds for the window's session).

## Rejected

- Taking updating out only for a window from another of his computers: his reason (an update fixes things) does not
  depend on how the session signed in, and two rules for one button is how the two paths came to disagree.
- Leaving the check gated: see above.

## Weakest premise

That what `/api/update` installs is always the release the board's own pinned channel names. Read at this commit: neither handler reads a
body or a query, so the caller chooses nothing; if it ever does, an unasked remote caller could choose what is
installed, and the gate would have to come back for that form.

## What would change my mind

A body field on `/api/update` or `/api/update/check` that picks the build, the channel or the source.

## Not measured

Nothing was pressed in a real window from another computer. The gate function is tested; the served check on the
card is Splinter's.

## Review round 1

One major: four iPhone logic suites (updates, aipolicies, automation, globalskills) cut the step-up list out of
`server.js` and used `'POST /api/update'` as their control that the list was found. With the route gone they would
fail in `ios.board-parity-7084.test.js` and in the next iOS pull request. Their control is now a route that stays
(`POST /api/update/rollback`), and the updates suite asserts the two freed routes are absent. Two stale comments
fixed. The reviewer traced both handlers: no body, query or header is read, no route writes the channel or the
release base, and an update installs only a strictly newer version, so going back cannot be reached through them.

## Review round 2

Nothing above minor. Taken: one control in the gate's test still used the update route, which now passes for any
session and so controlled nothing; it uses going back a version. Left, and said: the page and the phone keep a
generic arm that shows the computer's sentence for a refused check; it can no longer be reached from the check or
update routes and is still reached by going back and by the automatic-updates switch.
