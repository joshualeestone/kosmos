# eventpark-10959 (kosmos#10959)

Stacked on holdevent-10951 (kosmos#10951, Baron's): the outside-event hold exists only there. Rebase onto main once #10951 merges; the PR follows it.

## The call (reversed after review 1)
An outside-event hold does NOT make a project parked. Placing the hold is task activity (tasks.js setOnHold records `hold-set`, which lastActivityOf counts), so the project keeps the normal 14 quiet days from the hold; past them the quiet notice asks for one post in the room. A hold with no condition stays parked, as before.

First call was the opposite (parked), justified by holdstale nudging a long unchecked wait. Review 1 showed holdstale fires only on an owner's posts (3 since the hold), never in a silent room, so a forgotten event hold would never be nudged and never called quiet.

## Change
- engine/projectview.js activityOf `waits()`: an unchecked hold condition (holdUntilState's `unchecked: true`, set only for an event) returns false.
- engine/projectview.activity-8996.test.js: one test. Held 20 days ago in a room silent 30 days: not parked, called quiet. Held 3 days ago: within normal quiet (the hold is the newest activity). CONTROL: the same task held with no condition is parked. A fixture assert checks the board reads the hold as an event.

## Measured
- The new test fails with the line deleted (21 pass, 1 fail), passes restored.
- holdevent, holdstale, onhold and every projectview test (8 files): 129 of 129.

## Review 1 (sonnet, blind)
- BLOCKER taken: the holdstale premise was false (above); the call is reversed.
- WARNING taken: the first line was redundant (an event is never met); the new line changes behaviour and its test fails without it.
- NIT taken: the test now covers a silent room.
