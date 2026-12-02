# listswitch-9697: the board learns whether the iPhone New chat list switch came through an update

Card: kosmos#9697. Angel, 2026-12-02.

## Why

After updating to TestFlight 79, Josh's New chat list switch read off; he had turned it on in build 78. The app code
does not write or clear it (only the Settings toggle writes `kosmos.chat.uikitlist`). The board counts chat opens per
list, but has no record of the switch itself, so nothing can say whether a stored value survives an update.

## Finished looks like

- The phone keeps its own note of the last switch value it saw, with the build that saw it: written at each launch
  that can read storage and at each change of the switch in Settings.
- At the first launch of a new build (the note names another build, or there is no note) the phone stores the report
  `{ app, value, prev }`: value is the switch as stored now (`on`, `off`, or `unset` when never touched), prev the
  note's value (or `none`). It posts it to `POST /api/phone/list-switch` at the first chat shown, and keeps it, across
  runs, until a board answers it.
- The board keeps, per build (the last 30 builds), the first report, the time of the latest and how many.
  `GET /api/phone/list-switch` reads it, like `/api/phone/chat-opens`.
- So "did a stored on survive the update" is answered by one report: prev on with value off is a lost on; prev none
  with value unset is preferences gone altogether (or the note's first build).
- Tests: the engine (first report kept, a repeat only counts, refusals, unreadable file never overwritten, pruning by
  the latest report), the route (agent token refused), the iOS request builder found by
  server.ios-routes-6838.test.js without any edit to it (it scans the Swift sources; control: renaming the board route
  fails it), and LogicTests for the note: Josh's case (on in 78 set mid-run, off at 79 reports prev on, value off), a
  later run of the same build reports nothing, an undelivered report is kept, a delivered one forgotten, and the
  control where an update kept the value.

## Decided

- The comparison is made on the phone, against its own note, not on the board across two builds' reports: a value
  changed mid-run never reaches the board, and a build's first report can come from a later run, so a board-side
  comparison could not tell a loss from no change (review iteration 3).
- Captured in KosmosApp.init, before any view can change the switch, and only when FreshInstall.run() is clean
  (storage readable). Sent at the first chat shown: the one point where the phone is surely meant to be admitted.
- Its own file and route rather than a field on chat-open: an older board answers 404 instead of dropping a field.
- What an answer means (Board.listSwitchOutcome): a 2xx is delivered and the stored report forgotten; a 400 will never
  be taken, so it is dropped; a 403 or 404 (an older board, the case of a phone ahead of its Mac) stops for this run and
  keeps the report for a later run; anything else, or no answer (a 401 while the Mac starts, a timeout, a 429, a 5xx),
  is tried again at the next chat. Only a 2xx or a 400 ever forgets a report.
- The board keeps a build's first report and only counts repeats, so a resend after a lost answer cannot change it. A
  same-build reinstall (preferences wiped, prev none) therefore shows only as reports above 1 for that build.
- Rejected: a report on every launch (the question is per update), and reporting from Settings (the change is noted
  there, but the update is what is in question).

## Weakest premise

That the note and the switch live in the same storage, so an update that wipes one wipes the other: then a loss of the
switch alone shows as prev on, value off, and a wipe of everything as prev none, value unset. A wipe that took the
switch but kept the note would also read as prev on, value off, which is still the right answer to "was it lost". A
launch before the first unlock reads nothing and notes nothing, and a change in Settings in that run leaves the note
alone (it moves the note only once the note names this build), so the next readable launch of the same build still
makes the comparison; a value changed in between is then compared as it stands, so turning it off in such a run reads
as a lost on (a false answer, and a rare one: it needs a launch before the first unlock and a change in that run). A
report goes to the Mac the phone is on at that chat and is then forgotten, so another Mac's record can lack it. The first build that carries the note
has none from before, so it reports prev none: only the update after it can show a lost on.
