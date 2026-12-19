# missedpill-10153: see the Missed run word on an iPhone project row (kosmos#10153)

## Why
The web half was seen on the served 0.8.61. The iPhone half (PR #10165) has only logic tests: no test draws the row.
No simulator runs on the fleet Mac, so the picture has to come from the CI UI test job, which keeps design shots.

## What
1. `KOSMOS_SAMPLE_MISSED` (Debug builds only, already used for the Tasks list) also puts `summary.missedForYou` on the
   sample's Website project, through the real parser.
2. `DesignShotsUITests.testAProjectSaysMissedRun`: the Website row says Missed run, light and dark, and it is the
   only project row on the screen that does (the list is short enough to fit; archived rows never show a status word).

## Control
The same row on the plain sample, in light only, says Paused and no row on the screen says Missed run. Website is paused, so the first arm also shows
Missed run ahead of Paused.

## Not changed
No release code path: the sample is inside `#if DEBUG`.

## Weakest premise
The row is read by its VoiceOver label, which is built from the same word as the visible text but is not the visible
text. The kept picture is what shows the word itself, so a person or agent has to look at it before the card closes.
