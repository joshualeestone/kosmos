# eventpark-10959 (kosmos#10959)

Stacked on holdevent-10951 (kosmos#10951, Baron's): the outside-event hold exists only there. Rebase onto main once #10951 merges; the PR follows it.

## The call
An outside-event hold counts as waiting, so a project whose unfinished tasks all wait (on events, on other holds, or built and waiting on a release) reads as parked: quiet is expected. Reasoning, the rejected option and the weakest premise are on the card.

## Change
- engine/projectview.js activityOf `waits()`: an unchecked hold condition (holdUntilState's `unchecked: true`, set only for an event) returns true before the met test. Same behaviour as the branch already had by accident (an event is never met); now explicit, with the reason.
- engine/projectview.activity-8996.test.js: one test. An event hold alone is parked and not called quiet; with a built task, still parked; CONTROL: with an open task beside it, not parked and past normal quiet. A fixture assert checks the board reads the hold as an event.

## Measured
- The new test fails with the line flipped to `return false` (21 pass, 1 fail), passes restored.
- holdevent, holdstale, onhold and every projectview test: 129 of 129.
