# rowquery-10294: the room quick-sends test measures the words, not the row that holds them

Card: kosmos#10294 (Angel). RoomQuickSendsUITests' tall-post and three-post rooms go red on unrelated pull requests with
"an agent's words moved left of where they started (x62 to x12)".

## Finished looks like

The test reads where a post's words are, whichever accessibility element the query meets first, so a post that has not
moved never reads as moved, and one that has moved still does.

## Evidence (no simulator here)

- PR #10299's probe (run of 12-07, job 146388914362): in both rooms the element read at x12 is `w340 h156`, a whole
  row, where the words were at x62. The probe's own line: "shift at 18.5s ... read at x12, started at x62, on the next
  read x12 y116 w340 h156".
- The room's message row is one combined element (`RoomView.swift`, `.accessibilityElement(children: .combine)`): the
  28 pt avatar slot, 8 pt spacing and the bubble, from the list's 12 pt edge. Combined, it is a static text whose label
  holds the post's words, so `staticTexts ... label CONTAINS ... .firstMatch` can return it.
- My 12-06 21:09 reading of two kept result bundles: in their screenshots Dana's avatar starts at x12 and her words at
  about x62 after the "shift"; nothing on screen moved. Every failure is exactly 62 to 12 (50 = avatar 28 + spacing 8
  + bubble padding 14), never another distance.

## Change

`ios/KosmosUITests/RoomQuickSendsUITests.swift`: `wordsX(app, part)`: every match's frame read once, any match that holds
another match dropped (a row around words), then the narrowest. Used for the starting x and both
reads in the watch. `words()` stays for existence checks and the trace line. The sideways test
(`testASidewaysShiftOfTheRoomIsPutBack`) is unchanged: it stages a real shift and measures it.

## Accepted, not changed

- The sideways test reads `words(...).firstMatch` at its start and end, so the same row-or-words flip could reach it.
  It passed on every run read for this card, no answer arrives during it, and it measures a staged shift; changing a
  passing test without a failure to read is not this card. (Review round 2.)
- The starting read sits outside the watch's expected-failure block, so a row leaving the list at that instant records
  a failure; it did so before this change too (it read `agentPost.frame` there).

- Each look now reads every match's frame (up to about 8 for "Answer to" once four answers are drawn), so the 14 s
  watch takes fewer looks than before and a very short real move is likelier to fall between two. The trace's look
  count shows it. (Review round 3.)
- A start read that met the row alone (x12) would make the check unable to fail, a false green, as `firstMatch` could
  before. Not guarded; the start read's x and match count are printed (`the start read took x.. of .. matches`), so
  a green run says which it met. (Review round 3.)

## Rejected

- Uncombining the row in the app: the combined element is what VoiceOver reads as one post; the test must not change
  the app's accessibility to suit itself.
- Filtering by `minX > 30`: a number standing in for "not the row"; the narrowest match says it directly.

## Weakest premise

That a look never exposes the row alone. The probe saw the words element (x62) on the looks before the "shift", so both
are exposed at least then; a look with only the row would still read x12 (a lone row contains no other match, and
nothing else tells it from words). Not guessed around with a width threshold: the trace now prints how many elements
matched on each look, so a failing run says whether this happened. Review round 1 (Opus) raised it.

## Not run here

No simulator on the fleet Mac. The file type-checks against the iOS simulator SDK (a broken copy fails). The pull
request's own iPhone run is the measurement: `ui tests (sample board) 2/2` green on the tall and three-post rooms.

## Review state (12-07 01:23 CST)

Blind rounds: 1 Opus (2 warnings, fixed), 2 Sonnet (3 warnings: 1 fixed, 2 accepted above), 3 Opus (2 warnings: the
start read printed, the look cost recorded), 4 Sonnet (nits only): converged at 17b9721b1a. Still to run: the final
validation pass and the proof file, then the pull request, all after tonight's cut (the validation is heavy and the PR
starts an iPhone run).
