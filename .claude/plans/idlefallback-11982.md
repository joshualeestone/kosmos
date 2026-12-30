# idlefallback-11982

Card: kosmos#11982 (follow-up to #11717, served 0.8.73).

## Problem
The re-read pass types an instructions-changed notice on its own once a debt is 6 hours old and no line carried it
(#11717's fallback). That wakes an agent that has taken no turn at all, so feedback on 0.8.80 still sees notices waking
sessions with no new work. Measured on this board (0.8.80): 4 alone in 34 hours across 3 agents, 0 in the last 25.

## Call
Past rideMs, type the notice only if the agent took a turn since the debt began (`turnSince(rows, debt.at)` over
selfreport.history). No turn: act 'quiet', the debt stays owed (rides on the next line, a start ends it, GIVE_UP_MS
expires it; the marks are untouched, so a later notice still names those sections). Unknown history (null, a throwing
reader, a cut tail that may hide rows after debt.at) types as before.

A turn: a working, needs_you, blocked or idle row after debt.at, not a person's clear (by: operator). Not started
(gateDebt ends the debt on one) and not stopped.

Rejected: dropping the fallback (loses the outside-wake case it exists for); a longer wait (still a wake).

Accepted cost (review 1): an agent's FIRST outside turn after the wait now runs on the old instructions (before, the
notice was typed at 6 hours, ahead of it); the notice reaches it at the next pass. Only later outside turns are
protected. A quiet debt is held only until rideMs before GIVE_UP_MS, then typed as before, so it never expires untold:
a quiet agent is woken at most once per 7 days.

Weakest premise: every turn leaves a row. A runner whose turns write no busy or idle row reads as quiet and is told only
by its next Kosmos line, a restart, or the typed notice near GIVE_UP_MS (within 7 days). Measured: 119 self-report files on this board, every tail
covers the last 7 hours, 0 unknown.

## As built
- engine/instructionreread.js: turnSince (pure, exported), the check in passOnce after the rideMs check, doc lines.
- engine/instructionreread-ride-11717.test.js: the two "types after rideMs" tests now give the agent a turn (WORKED);
  4 new tests (quiet vs control; before/operator/stopped not counted; unknown types + cut-tail control; turnSince table).
- Mutations, each red then restored (cmp): check removed (3 fail), truncation ignored (2), operator counted (1),
  stopped counted (1), rows before debt counted (3).
- 22 test files naming the pass or the module: 968 tests, 967 pass, 1 skip (Windows-only #9267).
- Review 1 (opus): no BLOCKER. W1 quiet debt could expire untold: held only until GIVE_UP_MS - rideMs, test + control,
  mutation (window removed) red. W2 first outside turn unprotected: accepted, stated in the comment and above. NITs taken:
  started wording, module header, WORKED comment. Not taken: history read twice per owed agent (64 KiB, small).
