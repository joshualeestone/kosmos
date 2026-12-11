# decisionwords-10755 (kosmos#10755)

## What
The Tasks page's "Needs Your Decision" group has a description (`why`: the group heading's hover tooltip, `title` on its h3, which screen readers also read) in
`web/index.html` (`TSK_GROUPS`, the `decision` entry). It said the group holds "a repeating task you review that
missed a run". Since #10146 a repeating task with no reviewer whose run was missed while Kosmos was not running
lands there too (seen on public 0.8.56 by Mona Lisa), so the sentence named a narrower group than the real one.

## Change
Words only: "and a repeating task that missed a run, either one you review or one with no reviewer whose run did
not happen while Kosmos was not running."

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

Review round 1: the first wording ("one whose run did not happen because Kosmos was not running") was wider than the
rule. unreviewedMissedDown (engine/missedtell.js) needs NO reviewer at all, so an agent-reviewed task is not in the
group. Now "one with no reviewer". Deliberately left unsaid, as too fine for a one-line summary: the stop must last an
hour, an hour must pass after Kosmos is back, and every-few-minutes tasks are excluded. The sentence names who can be
in the group, not every condition for getting there.
