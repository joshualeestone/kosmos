# sweepwait-9486: kosmos#9486 slice 4, the minute sweeps that still block on safeRoster()

Slice 3 (statuspoll2-9486) left these sweeps on a blocking safeRoster() and said to rank them by the caller tally once
it shipped, rather than convert about 25 call sites blind. The tally shipped.

## Measured first (12-04 22:52 CST, this Mac's running board, ~/.local/share/kosmos/logs/board.log)
The newest [loop-held] line: 5187 ms held, 4127 ms in blocking commands, load 66.75, by
- server.js:32490, 1749 ms over 23 calls: the class-1 sweep (`roster: safeRoster()`, read in the running build's file)
- connlost-heal.js:174, 836 ms over 23: the connection-lost sweep
- runnerrestart.js:511, 764 ms over 22: the runner restart sweep
All three are once-a-minute sweeps. This branch moves exactly these three.

## In this branch
1. Runner restart (engine/runnerrestart.js): roster() is awaited (pass and tick), and a new optional fresh() seam does
   the just-before-restart check. The board passes sweepRosterWait() and safeRosterUnheld({ after: true }).
2. Connection-lost heal (engine/connlost-heal.js): the tick accepts a promise roster and stays busy while it waits. A
   reading that is not a list, a rejected one, and a throwing clock each skip that tick without leaving it busy. The
   plain-array path is unchanged. The board passes sweepRosterWait().
   Before a retry is sent, sweepOnce reads the cards again through an optional fresh(), at most once a sweep and only
   when it would send. It sends only to an agent whose fresh card shows the same lost connection (same error line),
   and addresses the line from those fresh cards. A failed fresh read sends nothing and counts no try. The tick asks
   its gate and brake again after the wait.
3. Class-1 (engine/class1-autohandle.js): the board awaits sweepRosterWait(). sweepOnce takes an optional fresh() and
   plans an agent again from its fresh card before writing trust or restarting. It is handled only if that plan is
   still trust-and-restart. A failed fresh read holds it and counts no attempt. fresh() is read at most once a sweep,
   only when someone would be handled. The load-bearing live-execution gate and the brake are checked again after the
   wait.

## Tests
Runner restart, connlost and class-1 each have engine tests for the new path. The class-1 tests use real fleet cards
on both sides. Each guard was removed once in a copy (never the worktree) and its test went red. The server wiring is
pinned by source in server.sweeproster-unheld-9486.test.js, and each pin was checked to fail on its revert. The #4588
connlost send pin now reads the fresh-at-send shape, like its agy-quota sibling.

## Review 1
- Taken (W1-W3, one fix): connlost's first version read the cards per send (12 lost agents meant 12 blocking reads
  in one tick), never re-checked the gate after the wait, and decided from the shared reading with no check of the
  agent's current card. It now has the fresh() seam above, like class-1, and checks the gate again after the wait.
  deliver is back to its original (session, text, r) form, so the #4588 pin reads as it did on main.
- Taken (N4): runner restart asks allowed() again last, after the fresh read and the reread, before a try is spent.
- Left (N5): after a restart in the first pass, the second pass may keep one tick of pre-restart idle memory from the
  shared reading. It cannot restart on that tick (max 0), and the fresh check stands before any later restart.

## Review 2
- Taken (W1): passOnce asked heldByMove once, before the awaited fresh read and reread, and restartAsync does not
  refuse a held agent. It now asks the hold again beside the last gate. legacyPassOnce already asks it at the write
  (beforeSteps), which is later, so it is left as it was (its #9374 test pins that path).
- Taken (N2): the tick asked roster() three times (tick, passOnce, legacyPassOnce); a pass could start a new round
  mid-tick and, on a failed round, clear its idle memory. Both passes now take the tick's reading. Tested with a
  pinned Codex so the second pass runs (a precondition asserts it).

## Review 3
- Taken (W1): the shared reading marks a pane that missed its gather `stateRead: 'unreadable'` (state unknown), where
  main's blocking read always looked. connlost counted that as a recovery and reset its run of lost sweeps, so under
  load a wedged agent might never reach MIN_SWEEPS. An unreadable card, or one read from a held screen, is now no
  reading: the entry is left as it was. A real recovered card still resets it (the test's control).
- Taken (N2): class-1's fresh() must answer synchronously; a promise now holds the handle with its own reason.
- Taken (N4): comments the change made false (server.js sweep-roster header, class-1 roster doc, connlost null note).
- Left (N3): class-1's escalate log, its log line's arm/prompt, and connlost's sticky escalated flag come from the
  shared reading. They only log or show; nothing acts on them. A follow-up if the page's "gave up" ever reads wrong.

## Review 4
- Taken (W1): review 3 also skipped a card read from an older screen (screenRead 'remembered'). On the shared
  reading that is common under load (a pane's text older than 3 s), so the skip could starve the retry again. Only
  an unreadable card (state unknown) is skipped now; a remembered card still showing the lost connection counts, and
  the fresh() check confirms it on a live read before any send. The test pins both directions.
- Taken (N2): makeTick's doc says to pass fresh(); without it the just-before check reuses the tick's reading.
- Accepted, stated: runner restart's idle test (assigner.idleCard) refuses remembered cards, so on a loaded board a
  Codex restart after an upgrade can wait more minutes than on main. The direction is safe (later, never wrong).

## Not in this branch, and why
- The other minute sweeps on safeRoster() (unanswered sweep, room-hold flushes and digests, the limit queue,
  auto-handoff, first-reply nudge, feedback nudge): they all send, and each needs its own "decide on the shared
  reading, read fresh at the send". Next by the tally, which now names whoever is largest once these three are gone.
- runnerupgrade's codexAgents(): every 30 minutes, not a minute sweep, and absent from the tally.
- Weakest premise: one [loop-held] line ranks the callers. The 4242 lines today include older builds' line numbers, so
  only the newest line was read against the running build's file. What would change this: a tally over more lines
  from 0.8.47 that ranks something else first.

## Review 5 (converged)
- Nothing above NIT. Taken (N1, N2): two class-1 comments still said the scrape is always live, which the shared
  reading made false (0cdc2dbd0c). The loop ends here: a round with no WARNING or BLOCKER.
- Validation: test:pre-pr on 0cdc2dbd0c (queued turn, rc 0, 2026-12-05 00:02 CST): 72 test files and the gates,
  681 tests, 680 pass, 0 fail. CI runs the full suite on the push.
