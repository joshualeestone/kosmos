# hopshots-9091: a simulator walk for Hop, the offline game (kosmos#9091)

Splinter, 12-26: give the phone-look cards a UI test on CI's hosted simulator with pictures on the card, needs-device
kept for the person. #9091 is in iPhone build 93 and waits on someone seeing it on a phone. No UI test drives Hop:
FailureScreensUITests photographs the offline screen (named failure-*, not exported) and never touches the game.

## What this changes
- DesignShotsUITests.testTheOfflineGame, light and dark: launches the existing sample offline screen
  (KOSMOS_SAMPLE_FAILURE=offline, with -kosmos.boardTheme as FailureScreensUITests sets it), finds the game by its
  VoiceOver label ("Offline game, score ..."), scrolls to it if needed (dragging on the title, since a drag on the game hops), asserts it is still across six shots of it
  (its clock is paused until the first tap: this is the control, and it can fail), keeps 9091-offline-game, taps it,
  asserts at least three different pictures across twelve shots (running). A second launch per theme adds
  KOSMOS_SAMPLE_HOP=7,1800 (HopModel's frozen mid-run frame, already in the app and used by nothing until now), asserts
  its score is not 0, and keeps 9091-offline-game-running: dots on the field and the K partly lit, the same every run.
- ui-sample.sh: DesignShotsUITests 23 to 24 (after the rebase). No app change.
- ios/LogicTests/hop/main.swift: one check that seed 7 at 1800 frames is mid-run (running, clusters, a score), so the
  "running" picture cannot show a finished run. Both launches also assert the game is wholly inside the window.
- The "Best N" text in the still pictures can differ between light and dark (the light run's best is saved before the
  dark launch). Cosmetic; no assertion reads it.

## Decided
- Motion measured by comparing element screenshots as bytes, so it is what a person sees.
- The running picture from the frozen sample frame, not a live run: a live frame is wherever the run happened to be
  (often an empty field just after a restart), and timing it was the review's main difficulty.
- Three pictures, not two, after the tap: a tap alone can change the hint (it follows the phase, not the clock), so a
  game whose clock never runs could still show two.

## Known overlap
#11868, #11882 and #11886 move the same count line; whichever merges later sets it to the sum.

## Weakest premise
That a run lasts long enough after one tap to show three pictures before the player can land on a cluster and the game
stops. Twelve shots are a second or more, and the game is tapped again every fourth shot so an ended run restarts.
A second weak premise: XCTest waits for the app to settle after a tap and before each element screenshot, and a view
redrawing every frame may count as busy; if that wait outlasts a run, the shots see fewer pictures. The test prints
UI-NOTE timings (tap returned, shots done) so the first CI run shows it. Either way the check fails red, never falsely.

## Rebase (12-27, Baron's turn order)
Squashed to one commit on its merge-base and rebased onto main a762e9f6de, after #11868, #11883, #11887, #11885, #11882
and #11886 merged. Two conflicts, both from their design shots: testTheOfflineGame and its pictures helper go at the end
of DesignShotsUITests, and the count line becomes 24 (main's 23 plus this one), with every card's comment line kept.
