# kosmos#9561: the Windows hold keeper, in its own module

Renet Tilley, 2026-12-13. Branch `holdkeeper-9561`, off main.

## What the card asks

The signed-out / out-of-usage hold in `engine/win32codexsup.js` (#5948, merged in #9626) is about fifteen flags in the
supervisor's closure, touched from `pump`, `send`, `stop`, two timers and the board-write queue. Move it into a module
of its own, with named states and transitions that `pump` and `send` call into and unit tests of its own. Behaviour
does not change, except the two fixes below (items 1 and 2). The contract is the #5948 suite (`engine/win32codexsup.signedout-5948.test.js`, 62 tests), which
keeps passing unchanged.

## The shape

`engine/win32holdkeeper.js` exports `createHoldKeeper(deps)` and the hold constants (`HOLDS`, `SIGNED_OUT_ON`,
`RATE_LIMIT_ON`, `RETRY_MS`, `QUOTA_RETRY_MS`, `RETRY_STRIKES`, `MAX_KEPT`, `DRAINING`, `holdOf`).
`win32codexsup.js` requires them and still exports the same names, so no caller changes.

- **The keeper owns all the hold state:** held, heldBecause, retryDue, clearDue, boardRefuses, keptOff, keptSaved,
  draining, clearing, strikes, the retry/persist/reload timers, seamWritten/Pending, clearOwed/Pending, spell,
  announced, inFlight and pendingHold.
- **The supervisor passes in what it owns:** the agent's name and runner, the kept store, the board reporter, the
  queue (the same array), `say`, and three reads (`isRunning`, `isTurning`, `pump`). Timers are injectable so the unit
  tests can see what is armed.
- **States**, read with `keeper.state()`:
  - `held`: a spell is under way, or a kept hold is waiting for the running turn to end;
  - `clearing`: a recovery clear is on its way, and no turn starts until it settles;
  - `draining`: the spell ended, and what it kept is still waiting its turn;
  - `released`: none of these.
  `clearing` can overlap a hold (a new spell starts while the last spell's clear is on its way), so `state()` reports
  `held` first. The overlap is kept exactly as before; removing it would be a behaviour change.
- **Transitions**, which are the supervisor's call sites:
  - `restore()`: the start's kept-file read;
  - `beforePump()`: a late hold's switch, or a deferred clear;
  - `mayRun()`;
  - `beginTurn(parts)`;
  - `turnHeld(kind, parts, r)`;
  - `landed()`: the turn has a result;
  - `retryFailed(parts, r, wasRetry, before)`: a strike (`before` clears the supervisor's put-back flag first);
  - `setAsideLast(parts)`;
  - `turnPassed(failedRetry, asideAs)`;
  - `turnThrew(parts, putBack)`;
  - `answeredAfterStop(r)`;
  - `full()`, `keepSent()`;
  - `stop()`.

## The three items from #5948's round 8 (12-01), decided here

1. **A late re-read does not cancel a retry timer armed from a failed start-up clear.** One early retry follows.
   *Fixed.* A late re-read that starts a new spell (`applyKept`, and the deferred switch in `beforePump`) clears an armed
   retry timer, as a new spell in `keepHeld` already does. The spell's own retry is due at once anyway, and if it comes
   back held it arms a fresh timer at the spell's own interval.
2. **A turn running at re-read that comes back held is put ahead of the older restored messages.** *Fixed.* The keeper
   counts the messages a re-read put at the front during the running turn (`olderAhead`). A batch that goes back (held,
   a strike, or a retry that threw) goes in after them, so the older ones still go first. The count resets when the
   turn ends. The kept file is written in the same order while the turn runs (the late-read messages,
   then the turn's own, then the rest); it used to put the turn's own first.
3. **A joined re-read can push the queue past MAX_KEPT.** *Kept as it is, on purpose.* The cap refuses NEW sends with a
   sentence the sender sees. The messages a re-read brings back were already accepted by an earlier run, and nothing
   would see them refused, so refusing them would lose them. A unit test pins it: over the cap, nothing restored is
   dropped, and the next send is refused.
   *Weakest premise:* memory and the kept file can grow past 100 by the size of one old file, itself at most 100.
   *What would change my mind:* a kept file seen anywhere with far more than 200 messages.

## Checks

- The #5948 contract suite and every other `win32codexsup*` test, unchanged. On this branch 2026-12-13 17:59: 122 tests,
  121 pass, 1 skipped across the seven `engine/win32codexsup*.test.js` files.
- New `engine/win32holdkeeper.test.js`: the transitions on their own, with a fake store, board and timers, plus a test for
  each of the three items. Items 1 and 2 fail on a keeper with the old behaviour put back, item 2 also for the kept
  file's order while a retry runs (review 5).
- Windows: Homer runs the contract suite and the new tests on the box (through Splinter).

## Not done here

- No change to what the board is told or when.
- Codex, Antigravity and Muse are not touched; they never hold.
