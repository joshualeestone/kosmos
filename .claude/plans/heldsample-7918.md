# heldsample-7918: a held question, seen on the iPhone's screens (kosmos#7918)

## The card
iPhone: a held question reads held on the project pill and Tasks rows. Built and merged (TestFlight 45 and 46); parked
needs-device until Splinter, 2026-12-04, took that off: the check that can run now is a simulator on a sample or
sandboxed board holding a `kosmos report needs_you --held` question (Angel's read).

## What exists
LogicTests pin the words (room: projectWord .questionHeld; tasks: rowLine and askWait "Held until you are back.").
Nothing draws them: no sample board has a held question.

## This slice
- `KOSMOS_SAMPLE_HELD=1` (Debug only, `Board.sampleHeld`): the sample board's Spring catalogue has Cleo's one question
  held (summary needsYou 1, needsYouQuestions 1, needsYouHeld 1; Eli's trust need left out, as any other need makes the
  pill Issue), and task 7's waitingOn carries `held: true`. Through the real parsers, as a board sends them.
- `HeldQuestionUITests` (2 checks, in ui-sample.sh): the Projects tab's pill reads Question held; the Tasks row for
  "Choose the cover photo" says "Held until you are back."; each with the plain sample board as the CONTROL.

## Calls
- **Sample board, not a sandboxed board.** It runs in CI on every iOS change. Rejected: a throwaway board with a real
  `--held` question, which also checks the board's JSON but only by hand on this Mac; the board's own fields are pinned
  by its tests (#7916).
- **A switch, not a changed default sample.** The design shots use the plain sample.

## Weakest premise
That the sample's JSON is the board's shape for a held question (`summary.needsYouHeld`, `waitingOn[].held`), as #7916
sends it. The LogicTests parse those fields; a board that renamed them would read as not held.

## After this
The card's look on a real board in a TestFlight build, by a person; then close.
