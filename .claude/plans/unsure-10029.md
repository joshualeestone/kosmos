# unsure-10029: Windows restart and removal answers say only what we know

Card: kosmos#10029, the leftovers of #7451 (PR #10030, which this branch is stacked on).

## What changes
- **A restart whose close may have landed** (taskkill gave no clear answer, only part of its tree was refused, /T ended
  part of it, or one look straight after a kill that reported success still saw it) ends
  "It may have closed anyway, so restart it again in a moment to be sure it is running." instead of
  "Nothing was changed." (`RESTART_MAY_HAVE_CLOSED`). It promises nothing about what happens next: a claude agent's
  supervisor resumes the same session, and a codex agent's recorded pid is its supervisor, which nothing restarts.
  A refused own-pid stop, a pidless agent, an unread list and a throw closed nothing, so they keep "Nothing was changed."
- **"may still be"** also for: still seen after a kill that reported success, and part of the tree ended.
- **When the list of running agents could not be read**, no close was tried: the removal says "we could not check what
  is running on this computer, so it may still be going", the restart the same, with "Nothing was changed."
- **A running agent with no usable pid** (`noPid`, new) says "We could not find which program on this computer it is"
  instead of "could not check".
- **One helper, `remove.restartWhyAfterSave`**, drops the restart's closing words where something was saved: the switch
  answers (server.js `switchRestartWhy`), the account move (engine/accountmove.js) and decline-imports. The plain
  restart route and decline-imports keep the "restart it again" next step (`keepNextStep`). It also repairs a missing
  full stop, which the account move lacked.
- The refusal pattern drops a `process "<pid>"` form taskkill never writes for `/PID`.

## Rejected
- Keeping the RESTARTING record when the close may have landed (round 7): reverted in round 8, because status.js
  carries a lapsed record on as "not back yet", so a codex agent the close took would read as restarting indefinitely.
  The question is on kosmos#10032.
- "it starts again by itself": false for a codex agent (round 1).

## Tests
engine/remove.win32-restart-3431.test.js (each flag through removal and async restart, with controls that keep
"Nothing was changed"), engine/win32stop.test.js, engine/accountmove-6173.test.js, server.switch-account-1373.test.js.
Each new test was red on the base where checked.

## Not covered
kosmos#10032: the card after a may-have-closed restart, Trust and Restart's "Nothing was changed.", a throw after the
taskkill, two NITs.
