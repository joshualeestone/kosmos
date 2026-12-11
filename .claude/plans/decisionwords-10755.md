# decisionwords-10755 (kosmos#10755)

## What
The Tasks page's "Needs Your Decision" group has a hidden description (`why`, read by screen readers) in
`web/index.html` (`TSK_GROUPS`, the `decision` entry). It said the group holds "a repeating task you review that
missed a run". Since #10146 a repeating task with no reviewer whose run was missed while Kosmos was not running
lands there too (seen on public 0.8.56 by Mona Lisa), so the sentence named a narrower group than the real one.

## Change
Words only: "and a repeating task that missed a run: one you review, or one whose run did not happen because
Kosmos was not running."

## Why these words
- engine/missedtell.js: a reviewed task (person as reviewer) is in the group while a run is missed, for any reason.
- #10146: any repeating task's run missed while Kosmos was not running is in the group, reviewer or not.

## Tests
No test pins the old sentence (grep for it found only web/index.html). Ran the 11 test files that name
TSK_GROUPS, the group's other words, or "missed a run": 125 tests, 113 pass, 0 fail, 12 skipped.

## Weakest premise
That those are the only two ways a missed repeating run reaches the decision group. If a third exists, the sentence
is narrow again, but no wider than before this change.

Checked: engine/missedtell.js missedForPersonCount counts exactly `personReviewMissed(t) || unreviewedMissedDown(t)`,
and server.js reads the same pair (`missedDown || personReviewMissed`), so the two cases above are the whole set today.
