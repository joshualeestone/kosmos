# launchstarted-11983

Card: kosmos#11983 (found by review 4 of #11982).

## Problem
An Antigravity launch (supervisor KosmosLaunch, bin/agy-report-bridge.js) and a Muse start (engine/musefront.js main,
which reported Stop) each recorded an automatic idle, not a start. So a relaunch did not end an owed re-read notice
(instructionreread.startedSince), the board took no instructions copy (server.js rememberRead on a recorded start), and
the launch read as a turn (selfreport.turnTakenOf; and turnSince on the #11982 branch, not yet on main). Muse's start was a plain Stop, the
same row as a real turn's end.

## Call
The launch reports `started` with turn 'launch'. selfreport keeps that mark on an automatic start only. The two readers
that place messages by turn marks read it as the launch idle it replaces: msgstatus.turnMark gives no mark (so an agy
that marks no turns still reads "cannot tell", not "not yet", and a launch after a message is no session end), and
answercheck.marksEndsNow reads it as an unmarked end (false until the next marked end, as before). Every other reader
sees a start.

Rejected: a plain `started` (msgstatus would read an unmarked agy as "not yet": a false claim; turnmarks-9496's control
caught it). Narrowing turnSince to idles after a busy row (Codex writes only a turn-end idle).

Weakest premise: no other reader keyed on the launch idle. Searched: msgstatus, answercheck (both handled), projectview
(reads started as idle, idleKind started, as for Claude), awaydigest (a start bounds a session: now true for agy too),
selfreport.turnTakenOf (a launch is no longer a turn: an Antigravity agent launched and never spoken to reads as never
having taken a turn, which is true).

## As built
- bin/agy-report-bridge.js: LAUNCH_EVENT -> { state: 'started', turn: 'launch' }; buildBody passes 'launch'.
- engine/musefront.js: reporter `launch` -> KosmosLaunch; main reports launch at start.
- engine/selfreport.js: turnOf keeps 'launch' on an automatic start; history returns it.
- engine/msgstatus.js, engine/answercheck.js: the launch start read as before.
- Tests: launchstarted-11983 (record, msgstatus + controls, answercheck + controls, startedSince), musefront (reporter +
  main source pin), agyseed-4417 and turnmarks-9496 updated (launch mark kept by the test's "old bridge" drop: it is the
  supervisor's, sent whatever agy's version). Mutations red: the msgstatus, answercheck, turnOf and history lines.
- 109 affected test files through queued-heavy: 2729 tests, 0 fail, 34 skipped.
- Review 1 (opus): BLOCKER selfreport.record and read treat an automatic start as a new run: a relaunch erased a question
  the agent asked (these runners have no start reminder), and cleared a Muse answer the person could see and the
  carried project. Fixed: record guards a launch start as it guarded the launch idle (refused over a wait on a person,
  ends a provider block only as that idle would); read does not clear project/final at a launch start (a launch start
  never lands over the agent's own wait, so read's 'restart' kind needs no change; a change there stayed green under
  mutation and was dropped). A refused launch start is an unrecorded start (server.js startedUnrecorded), so an
  owed notice is not ended for an agent with a standing question (accepted). Comments corrected (supervisor, server,
  selfreport Muse note, agyseed test). NITs: msgstatus arm asserts NOT_YET; test 4 title. Not taken: the musefront
  source pin (main takes the terminal and cannot be called in a test).
  Mutations red: the guard without the launch start, project/final cleared at a launch start.
