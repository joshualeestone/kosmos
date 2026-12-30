# launchstarted-11983

Card: kosmos#11983 (found by review 4 of #11982).

## Problem
An Antigravity launch (supervisor KosmosLaunch, bin/agy-report-bridge.js) and a Muse start (engine/musefront.js main,
which reported Stop) each recorded an automatic idle that nothing could tell from a turn's end. So a relaunch did not
end an owed re-read notice (instructionreread.startedSince), and the board took no instructions copy (server.js
rememberRead on a recorded start). Muse's start was a plain Stop, the same row as a real turn's end.

## Call (redesigned at review 2)
The launch stays an automatic idle and carries turn 'launch'. selfreport keeps that mark on an automatic idle only and
history returns it. The two readers that need a session start read it as one: instructionreread.startedSince (an
automatic idle marked 'launch' after the last owe ends the debt) and server.js /api/report (a recorded one takes the
instructions copy, an unrecorded one drops the old marks, as a `started` does). Every other reader sees the idle it saw
before; to the readers of turn marks (msgstatus.turnMark, answercheck.marksEndsNow) 'launch' is no mark, as the
unmarked launch idle was. A Muse front's start of a new conversation goes through the bridge's KosmosLaunch instead
of Stop (a resumed one still sends Stop, review 3).

Rejected:
- Reporting `started` with turn 'launch' (rounds 0 to 1). Review 1 found selfreport.record and read treat an automatic
  start as a new run (a relaunch erased an agent's question, cleared a Muse answer and the carried project); review 2
  found a dozen readers that key on a literal idle (the report route's turn-end work: activity turnend, tellPersonHeld,
  roomhold.flushOnIdle; roomhold.idleNow; every `sr.state === 'idle'` idleSince read by communityturn and the nudges;
  noteTurnEndRefusal). Patching each reader is a dozen chances to miss one; keeping the idle changes none of them.
- A plain `started` (msgstatus would read an unmarked agy as "not yet": a false claim).
- Narrowing #11982's turnSince to idles after a busy row (Codex writes only a turn-end idle).

Weakest premise: no reader treats a truthy `turn` on a row as "marked" without naming the value. Searched engine/ and
server.js for `.turn` reads: every one compares to 'start' or 'end' (msgstatus, answercheck, toolloop via history,
communityturn, #11982's turnSince), so 'launch' reads as no mark.

Not covered, stated: the Windows Muse start path (engine/win32*) sends no launch report, as before; Mac front only.
A Muse front restart that resumes its kept conversation reports the plain idle (review 3): whether a resumed Muse
conversation reads a changed AGENTS.md is unmeasured, so only a new conversation is marked; an owed notice is then
typed (at worst one extra). selfreport.turnTakenOf still counts a launch idle as a turn and launchedAtOf counts only
`started` (both as before, not regressions). A sender that may report for an agent can mark its own idle 'launch'
and so end its own owed notice (auto was already trusted for record decisions; the effect stays in its own notices).
A refused launch idle (over a wait on a person) is an unrecorded start: the old marks go and the debt stays (as for a
`started` that is refused). For #11982 (turnSince, not on main yet): a launch idle still counts as a turn there; once
both are on main, the second to merge makes turnSince skip an idle marked 'launch' (it ends the debt through
startedSince only when it comes after the last owe).

## As built
- bin/agy-report-bridge.js: LAUNCH_EVENT -> { state: 'idle', turn: 'launch' }; buildBody passes 'launch'.
- engine/musefront.js: reporter `launch` -> KosmosLaunch; main reports launch at a new conversation's start only
  (loadSession's `fresh`), idle otherwise.
- engine/selfreport.js: turnOf keeps 'launch' on an automatic idle; history returns it.
- engine/instructionreread.js: startedSince counts isLaunch rows.
- server.js: sessionStart (a `started`, or an automatic idle marked 'launch') for rememberRead / startedUnrecorded.
- Tests: launchstarted-11983 (record and stored row, msgstatus and answercheck read as the bare idle with a control,
  startedSince with controls, the record's guard, a server source pin), musefront (reporter + main source pin),
  agyseed-4417 and turnmarks-9496 (the launch mark kept by the test's "old bridge" drop: it is the supervisor's, sent
  whatever agy's version). Mutations red: turnOf, turnOf on any state, history, startedSince, isLaunch on any `by`,
  the bridge's report, buildBody, the server's sessionStart.

## Review log
- Review 1 (opus): BLOCKER selfreport treats an automatic start as a new run (a relaunch erased a question; project and
  final cleared). Fixed then by guarding a launch start; superseded by the redesign above.
- Review 2 (sonnet): four WARNINGs, all readers keyed on a literal idle (route turn-end work, roomhold.idleNow,
  idleSince, no test of a launch start ending a provider block). Redesigned: the launch stays an idle, so all four go.
  NITs: stale comments (gone with the revert; the Muse note in selfreport is main's again and true); the plan now
  says Mac front only; chat.js sent-watch and noteTurnEndRefusal are unchanged by an idle.
  127 files r2: 3352 tests, 1 fail (old #8416 source pin on the start line) -> pin updated, 69/69.
- Review 3 (opus): WARNING a Muse restart resumes its conversation, and nothing shows a resumed one re-reads its
  instructions, so marking it could clear a notice unread: only a new conversation is marked now (loadSession says
  fresh), a resumed one reports the plain idle. NITs: the bridge's Muse comment; turnTakenOf, launchedAtOf and a
  self-marked idle named under Not covered.
- Review 4 (sonnet): no BLOCKER, WARNING or CONVENTION. NITs taken: comments say "new conversation" (bridge, musefront,
  selfreport, server, test header, win32codexsup), plan lines, a control for the msgstatus equality arm, a wrapped
  line. Not taken: a redundant musefront assert (not present in this form).
- Review 5 (opus, whole change): no BLOCKER, WARNING or CONVENTION: CONVERGED. NITs not taken (recorded): the guard
  test's title says "keeping project and answer" but asserts only the state (main's guard keeps them; not this
  change's code); turnmarks-9496's comment "no mark at all" now means no turn mark; the operator control in the
  startedSince arm is a hand-built row history never returns (it pins isLaunch's `by` check only); and a premise named
  here: the agy launch report goes out seconds after agy starts (after the session claim and the sign-in check), so an
  instructions edit owed inside that window ends as 'restarted' and the copy taken is the newer file, though agy read
  the older one. Claude's `started` has a like window. When agy reads AGENTS.md is not measured either.
- Validation 1 FAILED: the new test file did not require test-support/tmpscope first (the #9104 guard; it leaked a temp dir). Fixed; round 6 confirms.
