# roomturn-11984

Card: kosmos#11984 (found by review 9 of #11982).

## Problem
When a working agent posts to a room, server.js writes an automatic working row that copies the standing row's
sentence with the project added. In a Claude turn's first moments that sentence is the hook's turn-start sentence, so
selfreport.history marked the copy turn 'start': a second turn start that never happened.

Measured on main: msgstatus already reads a second start with no end between as the same turn, so its answers do
not change (the card said they could; that part was wrong), except in a cut history whose cut falls between the real
start and its copy: the copy used to supply the start before the message (in turn), and now the answer is unknown,
the safe direction. The reader it hurts is #11982's turnSince (in PR #11985),
where the copy ends a notice span early. toolloop.endsTurn is fed by the report route only, which the copy skips.

## Call
Mark the copy at its source: the room post passes `carried: true`; selfreport.record keeps it only on an automatic
working row; history never derives a turn start from a carried row. The card's state, sentence and project are
unchanged.

Rejected: dropping the sentence from the copy (the card would lose its "answering a prompt" text, a visible change);
inferring a copy from "automatic working with a project" (no hook sends a project today, but nothing stops one);
narrowing turnSince instead (it is not on main, and the fix belongs where the mark is made).

Weakest premise: the room post is the only place the board copies a working row. Searched server.js's
selfreport.record calls (5): the others are a person's clear, a prompt press (idle), the report route and a leave.

## As built
- server.js: the room post's copy passes carried: true.
- engine/selfreport.js: record keeps `carried` on an automatic working row; history reads no start from it.
- engine/msgstatus.js: its note on the copy says it is marked now.
- engine/roomturn-11984.test.js: history with a carried copy and an unmarked control, the stored mark on three row
  kinds, a server source pin. Mutations red: history, record keeping it on any row, record dropping it, the server.

## Review log
- Review 1 (sonnet): no BLOCKER, WARNING or CONVENTION. NITs taken: the test reads a carried row (not an idle); the
  msgstatus note says what still needs its rule (Esc, old unmarked copies); the cut-history edge in the plan; the room
  post's field masker renamed `masked` (it sat beside `carried: true`). Not taken: a route test for the room post (the
  source pin stands; no cheap harness for that path).
- Review 2 (opus): CONVENTION the test did not load test-support/tmpscope first (#9104): fixed. NITs taken: the
  no-regression read uses its own row; the msgstatus paragraph re-wrapped. Not taken: a looser source-pin regex.
- Review 3 (opus, whole change): no BLOCKER, WARNING or CONVENTION: CONVERGED. NITs not taken: the "no regression"
  read is a smoke check (passes with or without the change); the test's "before requiring anything" comment (it
  means before selfreport); selfreport's older "same rule as toolloop.endsTurn" comment (a carried copy never reaches
  toolloop); a msgstatus-8961 test title now about unmarked copies and Esc.

### After the rebase onto 251f0d9081 (12-30 05:3x CST)
Conflict in engine/selfreport.js history()'s turn line, resolved by hand: kept this branch's `carried !== true` on the
start arm and #11986's launch arm.
- Round 4 (sonnet, the resolution and the whole change on current main): CLEAN at B/W/C. NITs: the proof predated the
  rebase (refreshed after validation); a narrow edge where a notice sent mid-turn with a carried copy as its first busy
  row is read as an unmarked notice turn, so a prompt press can end its span early: at worst one extra notice, not
  taken.
