# updatestate-11104: a read-only view of the update state (kosmos#11104)

## The ask

An agent verifying an update or a rollback had to read the Windows update helper's journal file by hand, or drive
the window through UI Automation (feedback collector, 2026-12-14, 0.8.60, Windows). It asks for a read-only CLI
view: the current version, the version on offer, the rollback target, and the last outcome with its reason.

## What already exists (measured on main be274f6a2c)

- `kosmos update` has only `--if-newer [--install]`. No read-only view.
- GET /api/status (server.js buildStatusBody) already carries every fact, for the page: `update` (installOffer),
  `updateManual` (manualOffer), `updateChannel`, `updatePhase` (the Windows journal phase), `updateRollback`
  (rollbackOffer), `updateAttempt` (lastAttempt: the Mac's install.status, or the Windows journal and status record,
  with its outcome and reason). An agent could read /api/status, but it is the whole board (agents, panes, projects)
  and its update fields are named for the page.
- The model to copy: `kosmos start-check` (kosmos#8865). One read-only route (GET /api/board/start-check), one words
  module that requires nothing (engine/startcheckwords.js) so both CLIs print the same sentences, the Mac CLI's
  cmd_start_check, and the Windows CLI's verbStartCheck (tools/windows/kosmos-cli.js).

## The change

1. `GET /api/update/state` (and HEAD), board token like every /api read, built by engine/updatestate.js from
   engine/update.js's own getters. Most are the ones the status body already reads for the page (installOffer,
   manualOffer, rollbackOffer, updatePhase, lastAttempt, updateChannel, lastLook). Four are added because the page
   does not need them and an agent does: `available()` (what is published, whatever this board can do about it),
   `installedRoot()` (is this an install that updates itself), `rolledBackTo(running)` (did a rollback land here),
   and `windowsJournalRead()` (the Windows helper's own last outcome, now exported, with the journal's `updatedAt`).
   Fields: platform, running, installed, channel, look, newer, offer, manual, rollback, rolledBackHere, phase,
   attempt, journal. It starts no install, no look and no network call: a test pins that the route calls none of
   poke, refresh, beginInstall or rollback.
2. `engine/updatestatewords.js`: pure, requires nothing, the lines both CLIs print. It says "nothing newer is out"
   only when `available()` is empty AND the last look reached and read the release list, with the look's time. It
   keys on `available()`, not on the two offers, because both offers are also gated on this board (ownership, the
   Linux press), so an empty offer is not "nothing published". A Windows rollback is worded as a rollback, and the
   journal's lines carry its time, since a finished journal is kept long after the swap.
3. `kosmos update --status` on the Mac CLI and the Windows CLI's `update --status`, printing those lines.
   `--json` prints the route's answer as it came, for an agent.
4. Tests: the words over each shape (nothing on offer, offer, manual with each of its three forms, rollback, each
   attempt outcome, a failed look, an install that could not be read) in engine/updatestate-11104.test.js; the real
   board and the real Mac CLI in server.updatestate-11104.test.js (as server.startcheck-8865 does, so no separate
   shell test); and the Windows verb in its own test there, not skipped off the Mac, so a Windows runner runs it.

## What it does not do

- No new record on disk. Every fact is read from what the update code already keeps.
- No change to what /api/status carries or to the page.
- No action. `--status` is read-only, and a test proves the route has no write path.

## Weakest premise

That `lastLook()` is a good enough witness for "the board asked the release host and heard back". If it can be
stale (a look from hours ago), "up to date" must name when it looked. The words module takes the look's time and
prints it, so a stale look reads as stale rather than as current.

## Review decisions (challenge loop)

- Deferred: a test pinning this module's "nothing newer" to the page's "Up to date" (repo convention 5). The page's
  verdict lives inside a DOM painter that the render harnesses lift whole, so the two cannot share a function, and
  they no longer derive from the same inputs: the CLI keys on `available()`, which is stricter than the page's
  offers. The page's own gap (an "Up to date" while a newer build is published but not offered here) is noted on
  kosmos#11104 as a follow-up rather than changed here.
- Deferred: a timestamp in the plan file's name. Most plans in this repo's .claude/plans/ are named by branch alone
  (measured 2026-12-14: 550 of 10,474 names carry an eight-digit date), and the pre-PR hook finds the proof by
  branch name.
- Deferred: a per-field "unreadable" list in the answer. `installed: null` already means its read failed (it is
  always asked, so null is never "not asked"), and every other field is null only when its getter had nothing or
  failed, which the words treat alike: neither is ever worded as a fact.
- Fixed: a finished Windows journal now names the version it was for as well as its time, so a journal kept from an
  older update cannot read as this one beside a newer running version.
- Fixed: with no attempt on record and a Windows journal that is unfinished, unreadable or records a run that did not
  finish (the new board mid-swap), the words no longer also say "no failed or unfinished update is on record".
- Deferred: words for the installer's refusal codes (locked, immutable, appmanagement, permissions). The code is
  printed inside a sentence that already says the installer refused before removing anything; a word list for four
  codes would be a second copy of text the page keeps.
- Changed existing test: tools.windows-kosmos-cli-verbs-parity.test.js no longer lists `update` in PERSON_ONLY_VERBS,
  since Windows now has the verb (`update --status`).
- Not changed: "This version is where a rollback landed." rests on update.js rolledBackTo(running), which is keyed on
  the running version and returns false off Windows, so it cannot outlive a later update.
- Reworded: the no-attempt line says "This board holds no record of a failed or unfinished update", since a record
  is cleared by a later success or a restart.
- Fixed: on Windows a null rollback offer says "This board offers no rollback right now", not "no earlier build is
  kept": rollbackOffer() is also null when a kept build is withheld (another board owns the install, a OneDrive or
  Program Files location, the kept copy being removed).
- Fixed: the not-an-install line no longer names a source run as its cause (on Windows a bundle running from the
  updater's work folder reads the same).
- Renamed: the answer's `latest` field is `newer` (a published version newer than the one running, else null).
- Changed existing test: cli.exit-status-help-7886 pins "kosmos update --if-newer also ends with 3", since
  `--status` exits 1 on a refusal like most verbs.
- Deferred: a Windows status record cannot say whether a failed run was a rollback (windowsStatusRecord drops that
  flag), so the attempt line words it as an update; the journal line beside it does say rollback.
