# Android room notice: the board's words for stuck messages and a refused command (kosmos#11213)

## Problem
The room's needs-you notice words each reason from `Rooms.needsWhy`. The board's `PJ_NEEDS_WHY` has gained `kos_refused`
(#10454) and `delivery_stall` (#10009); the app's map has neither, so both read "Kosmos needs you to look at it."

## Change
- `RoomsLogic.kt`: both reasons, in the board's words, with Open.
- `RoomsLogicTest.kt`: one test reads `PJ_NEEDS_WHY` from `web/index.html` and requires the app's map to equal it (reasons,
  words and buttons). A line it cannot read is an error, not a skip. A second test checks the two rows themselves from a
  route answer.
- `android.needswhy-11213.test.js`: the same comparison in the board's own suite. `android.yml` runs only on a change
  under `android/`, so without this a reason added on the board alone would go green on its own PR.

## Finished when
- Both reasons read as the board words them.
- The test fails when the app's map misses one of the board's reasons.

## Decisions
- The app keeps its own map, with a test, rather than the engine sending the sentence: that is how the iPhone does it
  (`ios/LogicTests/room/main.swift` has the same check both ways).
- The whole map is compared, not only the names, because words that drift are the same fault for the person reading them.

## Overlap
Kano's #11154 also changes `RoomsLogic.kt`; this rebases if that lands first.

## Weakest premise
The test reads the board's source one line per reason. A reformatted `PJ_NEEDS_WHY` fails it loudly and the test must then
be updated.
