# updatingmsg-10275: during a self-update the CLI says it is updating, not "not running"

**Finished looks like:** while an installer holds the board's pause for an update, a verb that needs the board waits for it (as for a busy board) and, if it is still not back, says Kosmos is updating itself and not to restart it; `status` says so at once with its old exit code; `open` refuses instead of starting a board mid-swap; "not running ... kosmos start" stays for a board that really is down.

**Change (install/kosmos):** `_update_in_flight` = `kosmos_live_pause` (board.stopped plus a by-install name whose installer still runs). `healthy()` waits on a "down" reading while it holds and records `HEALTH_UPDATING`; `HEALTH_STATE` stays "down", so every other reader is unchanged. `say_not_up` and `cmd_status` have the updating words. `cmd_start`, `cmd_open`, `cmd_status` set a no-wait local. `cmd_open` refuses during an update.

**Rejected:** trusting logs/install.started alone (also left by an interrupted install, when the board needs starting); a new HEALTH_STATE value (about 25 readers, including start and restart); a fixed single retry.

**Proven:** 7 new cases in cli.updating-health-10275.test.js; main's CLI turns the 4 update cases red while both controls (a stamp with no pause, a pause whose installer exited) stay green; status without its no-wait local goes red on timing; cli.busy-health-4466 65/65; full pre-pr passed.

**Not covered:** the short gap between `kosmos start` clearing the pause and the new board answering, and the Linux held-changed restart that writes a plain marker. The open refusal is not perturbed red (it would start a real board); the old path was read.

**Weakest premise:** that the installer holds a live pause for the whole time the board is down (review 2 read setup.sh: it does on the main path).
