# kosmos#10189: a Stop during a handoff wait must not say the agent is restarting

## Finished looks like
A person presses "Stop the move" (the offer beside a refused Update or restart) while an account move waits for an
agent's handoff. The page says "The move will stop. Kosmos puts the agents ..." and names no agent as restarting.
A Stop during a restart still says "once X has finished restarting".

## The fault
`offerStopMove` already words it by `out.waitingForHandoff`, and the board sends that field
(`engine/accountmove.js` `view()`). `stopAccountMove` rebuilt the answer as `{ ok, said, waitingFor }` and dropped
the field, so the right branch could never be taken.

## The change
- `web/index.html` `stopAccountMove`: carry `waitingForHandoff: true` on, only when the board says so. An answer
  without it is the same object as before (the #6214 test's exact-object assertion still holds).
- `web.account-stopmove-6214.test.js`: the new case and its control.
- `docs/browser-checks/render-acct-stopmove-6214.js`: the toast arm runs twice more, at both widths, with the board
  answering "waiting for its handoff"; Chromium and WebKit.

## Decisions
- Fixed in `stopAccountMove`, not by a second fetch in `offerStopMove`. Rejected: reading the move again after the
  stop; one answer already says it.
- The Settings row's own Stop (`acctStopClick`) hands the same answer to any offer on screen, so it is fixed by the
  same line. It writes no sentence of its own.

## Checked
- The new unit test and the four new rendered lines fail on main's page and pass with the fix.

## Known, and left
- The words for the wait are not new: "The move will stop." says nothing about the agent being put back beyond
  the sentence that follows it for every agent.
- Not run against a real move on a real board.
