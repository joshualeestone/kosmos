# restartsandbox-9559: restart through the installed kosmos CLI only when it would stop THIS board

Card: kosmos#9559 (found reading #9557's Mac and Linux side). Splinter claimed it for me 22:33 CST 11-30.

## Finished looks like
- `engine/boardrestart.js`: the default installed-CLI lookup (`defaultInstalledCli`) offers `bin/kosmos` only when the board.pid in that CLI's home (KOSMOS_HOME when set, else the CLI's own folder, exactly as install/kosmos:45 and :154 resolve it) names this process. A board run from a person's installed app with a sandbox data root sees the person's board pid there, so `canSelfRestart` on Mac and Linux cannot fall back to `kosmos restart --force`. It answers canRestart:false with a reason: `OTHER_BOARD_NO_RESTART` when board.pid names another process, `NO_RECORD_NO_RESTART` when there is no board.pid or it holds no pid (empty, garbage). Both only when an installed CLI really sits beside the code. The page does not show this reason today (server.js:880 reads only canRestart, so Restart is simply not offered; a refused press logs it to the console), but the sentences are kept plain for when it does.
- All three callers go through canSelfRestart: the stale-engine check that decides whether the page offers Restart Kosmos (server.js:880), the `/api/engine/restart` route (8782/8790), and the Kosmos switch (10202/10220).

## Decided
- Ask the question directly ("would this CLI stop THIS board?") instead of guessing "sandboxed" from the environment. My first two versions read sandbox.js's four folders, first from process.env and then from the pre-world environment. Challenge round 1 showed process.env refuses every named world (#2628's mistake). Round 3 showed even the pre-world reading refuses a supported install in a non-default KOSMOS_HOME, whose setup sets the data roots itself and whose restart was safe. The pid file has neither problem.
- Both ways the CLI starts a board write that board's own pid to board.pid: the direct start (`printf '%s' "$_launched" > "$PIDFILE"`) and the supervised run (`printf '%s' "$$" > "$PIDFILE"` and then exec, which keeps the pid). This Mac's own install read 16974 = the live board's node at 22:5x. A missing or unreadable pid file refuses, which is the safe direction.
- Guard the default LOOKUP, not canSelfRestart's branching. The existing restart tests inject a stand-in CLI through setInstalledCli to test the fallback on purpose. `setInstallProbeRoot` lets a test point the REAL lookup at a stand-in layout (excused as a seam in engine.reachable.test.js).
- The board's own-job paths (launchctl on Mac, systemd on Linux) are left as they are. Each stops a job only when that job's process is this board (launchctlKeepAlive's `job.pid === process.pid`; linuxboard.js canRestart's MainPID check), so it cannot stop another board.
- Windows (`schtasks`) is #9557's, Homer's lane; not touched.

## Weakest premise
That every way a person's installed board is started writes ITS OWN pid to board.pid. Read for both install/kosmos start paths (the direct start's `$!` after the exec chain env/nohup/node; the supervised run's `$$` then exec). Measured on this Mac at 23:12 CST 11-30: board.pid reads 16974, and the live board is pid 16974, started at 17:03 today, so after a real restart cycle. A board started some other way (a wrapper that does not exec, or a pid file clobbered by a failed second start) would be refused with NO_RECORD or OTHER_BOARD and lose self-restart. That is the safe direction, and it is the residual challenge round 8 named.

Also: that nothing else on such a board touches the person's install. `update.installedRoot()` (update.js:833-846) would run setup.sh against it; carded as #9560.

## Measured
- engine/boardrestart-sandbox-9559.test.js: 10/10 at the final commit. The real lookup is pointed at a stand-in install (bin/kosmos, app/server.js, board.pid). Spawns are recorded, never run. Nothing real is read: HOME and the unit folder are empty temp folders, and launchctl/systemctl are refusing stubs. The arms:
  - board.pid names this process: offered (CONTROL). Another process, or no file: refused. Whitespace around the pid: still offered.
  - KOSMOS_HOME wins over the folder beside the CLI, both ways.
  - darwin and linux, board.pid names another board: refused with OTHER_BOARD_NO_RESTART, nothing spawned. No board.pid, an empty one or one holding garbage: refused with NO_RECORD_NO_RESTART, nothing spawned. CONTROL: board.pid names this board, so `<stand-in>/bin/kosmos restart --force` is spawned.
  - The spawned restart keeps KOSMOS_HOME (the env handed to the spawn is read back).
  - An injected CLI is not blamed on another board, and setInstalledCli(null) puts the real lookup back.
  - A board run from source keeps its own reason.
- Mutants on the final file, each red, restored after: the lookup ignores board.pid (6 of 10 red); KOSMOS_HOME ignored when reading (2); KOSMOS_HOME stripped from the spawn (1); the injected-CLI check dropped (1); setInstalledCli(null) not restoring (1); one sentence for both refusals (1); a non-numeric board.pid taken as a pid (1).
- Related tests (boardrestart-2238, linux-4918, win32-570, server.engine-restart-4408, server.switch-arms-2238, engine.reachable, windows-coupling-audit-1732, use-strict-first-5663) with the new file: see the PR body for the count at the final commit.
