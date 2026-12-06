# leaveit-10161 (kosmos#10161)

Built on pjmissed-10153 (Ice Cream Kitty's #10153, head 599df01c9b), which holds the missed-leave route; rebased onto
main once that merges. She confirmed (m10398) the phone side is this card's and gave the route's answers.

## Decision
- iOS Tasks row: a "Leave it" button under the sentence that offers it, on a row with repeatMissedDown under Needs Your
  Decision. Tasks.offersLeaveMissed is the same rule as repeatSentence's offer, and a test holds the two equal per row.
- POST /api/project/<id>/task/<n>/missed-leave, body {} (Tasks.leaveMissedRequest). The route takes the screen only; the
  app's requests already say so (Sec-Fetch-Site, #7075).
- The answer becomes the tab's notice line in the page's words: 200 "Left task N for its next run."; 409 "not waiting on
  you" is "Task N is no longer waiting on you." (another device or the run got there first), never an error; other
  refusals are the Mac's words as a sentence. Said aloud; the list is read again.
- Outlined capsule, not filled: Answer stays the row's main act.

## Rejected
- On the task page instead of the row: the card allows either; the row is where the sentence offering it is.
- A confirmation step: the page has none, and a later miss brings the wait back.

## Weakest premise
Not seen on a phone: no simulator may boot on this Mac while Josh uses Kosmos (Splinter 15:41). Verified by the logic
tests and an app build; the look and the tap are unmeasured.

## Iterations
1. Sonnet: no blocker. Taken: the show rule also needs `repeating` (rowLine's gate), with a non-repeating fixture; a row-level VoiceOver action "Leave it for the next run"; the button is disabled and dimmed while one is in the air. Logic 194/194; app builds.
2. Opus: BLOCKER, measured: Board.isProjectId is in BoardRoom.swift, which 14 runners that compile TasksLogic.swift do not compile (run-ready, in CI, failed). Fixed by encoding the id as encodeURIComponent does, no dependency; run-tasks.sh reverted; every runner that compiles TasksLogic.swift passes. Should-fix taken: the tab's line clears when the person returns (as tskLoad). Nits taken: no VoiceOver action while one is in the air; a source check that the row uses the rule and the request.
