# eventpark-10959 (kosmos#10959)

Built on holdevent-10951 (kosmos#10951, Baron's), which brought the outside-event hold; rebased onto main after it merged (PR #10965).

## The call (reversed after review 1)
An outside-event hold does NOT make a project parked. Placing the hold is task activity (tasks.js setOnHold records `hold-set`, which lastActivityOf counts), so the project keeps the normal 14 quiet days from the hold; past them the quiet notice asks for one post in the room. A hold with no condition stays parked, as before.

First call was the opposite (parked), justified by holdstale nudging a long unchecked wait. Review 1 showed holdstale fires only on an owner's posts (3 since the hold), never in a silent room, so a forgotten event hold would never be nudged and never called quiet.

## Change
- engine/projectview.js activityOf `waits()`: an unchecked hold condition (holdUntilState's `unchecked: true`, set only for an event) is 'event': not parked. When every unfinished task waits and at least one only on an event, activityOf adds `eventWait: true`, and restingWhy reads it as resting, so the members' stale summaries still read "no update expected" (review 2).
- engine/projectview.activity-8996.test.js: one test. Held 20 days ago in a room silent 30 days: not parked, called quiet. Held 3 days ago: within normal quiet (the hold is the newest activity). CONTROL: the same task held with no condition is parked. A fixture assert checks the board reads the hold as an event.

## Measured
- The new test fails with the line deleted (21 pass, 1 fail), passes restored.
- holdevent, holdstale, onhold and every projectview test (8 files): 130 of 130 after review 2.
- After the rebase onto main: projectview activity, resting and main test files, holdevent and holdstale (5 files): 100 of 100.

## Review 1 (sonnet, blind)
- BLOCKER taken: the holdstale premise was false (above); the call is reversed.
- WARNING taken: the first line was redundant (an event is never met); the new line changes behaviour and its test fails without it.
- NIT taken: the test now covers a silent room.

## Review 2 (opus, blind)
- No blocker. The two factual claims verified with file:line.
- WARNING taken: restingWhy read `expected === 'parked'`; the members of an event-waiting project would have read overdue. Now `eventWait` keeps them resting; test in projectview.resting-9497 through renderShow (red without the restingWhy line).
- WARNING taken: why a plain hold stays parked is now stated (it names no end, so nothing it waits for can pass unnoticed).
- WARNING taken: the quiet notice is passive (shown in `project show`, acted on by an agent that reads it). Said so on the card.
- NITs taken: the fresh case asserts not parked; the holdstale reference names MIN_POSTS. Kept: the test injects the hold's time rather than placing it through setOnHold (the hold-set row and lastActivityOf's reading of it are cited in the comment).

## Review 3 (sonnet, blind, whole branch): converged
- No blocker, no warning.
- NITs taken: tests for an event beside an unmet dated hold and a built task (not parked, resting), and for a paused project (its own reason, no eventWait); the plan's test count.
- NIT kept: the plain-hold sentence is the reason the plain hold is left as it was; it stays.

## Review 4 (opus, blind, whole branch, after the rebase onto main)
- No blocker, no warning. The fields read (`unchecked` from holdUntilState, `hold-set` counted by lastActivityOf) are what main's #10951 code produces. NITs taken: activityOf's comment names the event-hold exception; the plan's stacking line and counts.
