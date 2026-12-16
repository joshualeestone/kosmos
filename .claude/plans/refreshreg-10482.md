# refreshreg-10482: the board refreshes Kosmos's registration at each start (kosmos#10482)

**Posture:** production

## Problem
On Windows, the Path entry that lets a person's own terminal find `kosmos` (and the Start menu shortcut and the
Settings > Apps entry) is written only by Kosmos.exe's every-launch registration (RefreshWindowsRegistration). An
in-app update (the Update button and the automatic one) stops the board, swaps the folder and starts the board again
from its `\Kosmos\board` logon task; it never runs Kosmos.exe. A window the person had open keeps running across the
swap as the same process. So after an update a new terminal could not find `kosmos` until the person closed Kosmos and
opened it again. Measured on the Windows box 2026-12-16 08:22 to 08:30 CST (card comment): the entry stayed missing
through a rollback and an in-app update; one plain launch of Kosmos.exe put it back.

## Change
- tools/windows/KosmosLauncher.cs: a one-shot flag `--refresh-registration`, answered at the top of Main like
  `--check-run-folder` (#1765): no box, console, install, update or board. `RefreshRegistrationAnswer` registers only a
  real build (`IsKosmosBuild`) in a folder the #1765 rule allows (`UnsafeRunFolderReason` is null), then runs the three
  steps and prints one JSON line (`done`, and each step's problem or null). The three steps move into one shared
  `RegisterHere`, used by a launch (`RefreshWindowsRegistration`) and by the flag, so the two cannot drift.
  Kosmos.exe rebuilt and signed; `verify-launcher.ps1` OK.
- engine/win32registration.js (new) + one guarded call in server.js's `start().then(...)`, once the board answers on
  its port (with a `.catch`; the step never rejects): the board that owns the install runs its own Kosmos.exe with the
  flag, bounded (30 s), hidden, with an env guard (KOSMOS_REGISTRATION_RUNNING) so a board started by that run never
  runs it again; the answer goes to board.log.

## Decisions
- The launcher does the work, not node: the Path rules (read unexpanded, keep the value kind, never setx, the entry
  recorded in the Apps key, the length limit, the broadcast) took several rounds; a node port would be a second copy.
  This is the `--check-run-folder` pattern. Rejected: a node port of AddBinToUserPath; restarting the person's open
  window after an update (it would close a window in use).
- Known trade-off, accepted: the board does not wait for the Kosmos.exe it starts, and on Windows a child outlives its
  parent, so for its short life (under a few seconds) it holds its own image in the install folder. An update or
  rollback swap that began in that moment would meet a held file, retry for its bound (1 to 2 s) and stop as `held`,
  which the next board start finishes; nothing is lost, but the stop names "a program may still be running" rather than
  this step. It cannot overlap the updater's own confirm-or-roll-back of a new board, because the call is in
  server.js's `start().then(...)`, once the board answers on its port (review 2 found the first version called it from
  the boot block, before listening, where a new build dying while starting would already have started the child; it was
  moved, and a test pins it there). So a board that runs the step answers, and a board that hands off never runs it.
  The automatic update downloads and stages for many seconds before any swap. What remains is a person pressing Roll
  back or Update within a second or two of a board having started. Measured on the box: the step's line is in
  board.log about 4 s after the task starts, node's own start included. Rejected: having the swap find and wait for
  (or end) such a child, or recording its pid for the updater's held message, which puts process enumeration into the
  updater's critical path for a window this small; ending it when the board exits does not help, since the updater
  ends the board's process outright. What would change it: a `held` update traced to this step.
- Known trade-off, accepted (review 3): the uninstall. Kosmos.exe --uninstall asks the person first, has the engine
  stop the board, then removes the Path entry, the shortcut and the Apps entry. A registration child that a board
  started in its first second or two could, in principle, outlive that board and re-add an entry the uninstall had
  just removed. It needs the person to answer the uninstall's questions within that second or two of a board start.
  Rejected: having the child take the launch's install lock (`Local\Kosmos.InstallOrUpdate`), because the uninstall
  does not take it, so it would not close this; making the uninstall take it is a change to the uninstall, beyond this
  card. What would change it: an entry found after an uninstall, traced to this step.
- A plain Kosmos.exe launch now registers twice: once in its own launch duties, then again when the board it starts
  runs this step. Harmless (the steps change nothing the second time) at the cost of one more short run. The two can
  also run at the same moment (a newer zip launched updates the install, and its installed Kosmos.exe registers while
  the new board runs this step). Both write the same values, so the result is the same; two saves of the Start menu
  shortcut at once can make one fail with a sharing error, which shows only as a problem line in board.log or the
  launch's console, and the other save has written the same shortcut.
- Run at EVERY board start, not once per version: the step is idempotent (the shortcut is skipped when unchanged since
  #11106, the Path is written only when it changes, the Apps entry is rewritten as every launch already does), and a
  per-version marker would be one more piece of state to get wrong. Cost: one short Kosmos.exe run per board start.
- Only the board that owns the install (`update.updateOwnerRefusal()` is null): a sandboxed or throwaway board must
  never point the person's real Start menu and Path at a test folder.
- The board reads the flag from the Kosmos.exe file before running it (UTF-16, as a .NET string literal): a launcher
  that predates the flag would take it for an ordinary start, with a window.
- Registration from the flag honours the #1765 unsafe-folder rule, so it cannot register a folder a launch would refuse.

## Test
- engine/win32registration.test.js: every seam (platform, env guard, owner, bundle root, exe, flag-knowledge, run): it
  runs once with the right args, bound, hidden window and env guard; logs each problem; logs a refusal; starts nothing in
  eight not-applicable cases; never rejects on a failed, unreadable or throwing run; readAnswer's shapes; knowsFlag
  reads UTF-16 only.
- tools.win-registration-10482.test.js: Main answers the flag before the console, the #1765 check and the uninstall,
  and its branch does nothing else; the answer checks the build and the folder before registering; one shared
  RegisterHere with the Path step after the Apps entry; the board calls the step once, inside start().then after it
  answers on its port, in a try with a .catch (the control: this test fails on the earlier boot-block placement);
  the flag is spelled alike in both; the built launcher refuses in a non-build folder in one JSON line and writes
  nothing (Windows only). Control: the 5 launcher tests fail on main's launcher.
- tools.win-installer-native.test.js #5358: reads the step order in RegisterHere, and the launch must call it.
- Device check on the Windows box (installed served 0.8.62 with the branch's step and signed Kosmos.exe): the Path
  entry removed, the board restarted from its task only, the entry back within 20 s, board.log says so; the Start menu
  shortcut kept its bytes and time. Restored byte-equal after.

## Weakest premise
That running the registration at every board start has no person-visible effect. The device check showed none (no
window, no box, the shortcut untouched), but it ran on a box where everything was already registered except the Path.
A person who deliberately removed the `kosmos` Path entry gets it back at the next board start, as a launch already did.

## Done when
On Windows, after an in-app update from a build without `bin\terminal` on Path to one with this change, and with no
Kosmos.exe launch in between, a new Restricted PowerShell runs `kosmos` and gets the new version. Checked on the box
once a release carries it (needs-release).
