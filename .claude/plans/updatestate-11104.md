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

1. `GET /api/update/state` (and HEAD), board token like every /api read. It answers from the same calls the status
   body makes, and nothing else: `running`, `channel`, `offer` (installOffer's version or null), `manual`
   (manualOffer: version plus command, download or held reason), `rollback` (rollbackOffer's version or null),
   `phase` (updatePhase), `attempt` (lastAttempt). It starts no install, no look and no network call: a test pins
   that the route calls none of poke, refresh, beginInstall or rollback.
2. `engine/updatestatewords.js`: pure, requires nothing, the lines both CLIs print. It never says "up to date" unless
   the board's last look reached the release host (lastLook), because an offer of null after a failed look is not
   "nothing newer".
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
