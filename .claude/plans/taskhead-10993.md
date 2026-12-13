# taskhead-10993 (kosmos#10993)

## Finished looks like
On a phone (390 wide) a task page's title has the page's width and its state buttons sit under it; a computer's head and the project page's head are unchanged.

## The call (design, reversible)
- Under 640 px (the width the two-button rule above already uses, #10704), the task page's head row wraps: the title block takes 100% and the state goes on its own line, left-aligned at its own width. Not full width: Mark as done is the page's one strong action, but a full-width bar would shout on a page that is mostly read. Left-aligned keeps it directly above the note that says what it does.
- Width only, not touch: a narrow window on a computer squeezes the title the same way.
- Scoped to `#pj-task-view > .pjhead`: the project page's head is also `.pjhead` and keeps its row.
- Rejected: moving the button into the DOM after the note (a markup change, and the button would leave the head the edit form and the 5 s repaint rely on).
- Weakest premise: that the state should come before the "Marking it done closes it here" note rather than after it. It reads as button then explanation, as on a computer.

## Measured
- render-taskhead-10993.js (new): 10 pass on the first commit; 12 after review 2 added H2b. On main's page: H1 and H2 fail in light and dark (the button beside the title; title 155 px). The rule widened to every `.pjhead`: H4 fails in both themes.
- browser-checks-*.test.js and tools.browser-checks-*.test.js: 145 pass.

## Review 1 (opus, blind)
- No blocker, no warning. NITs taken: two stacked buttons are one equal-width column (they read ragged at natural widths); H2 asserts the equal width; H4 asserts the project page is showing. NITs kept: H3's "level" test (it fails if the button drops below the title, which is the risk); the width-only query does not reach a narrow consolidated column on a wide window (not a regression; the same as #10704's rule).

## Review 2 (sonnet, blind, whole branch)
- No blocker, no warning. NIT taken: H2b opens the one-button task after the built one on the same page and asserts has-accept is off and the head is a flex row again. NITs kept: the check's `width < 640` against the query's `max-width: 640px` (nothing runs at 640).
- Mutation for H2b (the page adds has-accept but never takes it off, from a saved copy, restored): H2b fails in both themes.

## Review 3 (opus, blind, whole branch): converged
- No blocker, no warning. NITs taken: H2 also asserts the two buttons stack (Accept starts below Mark as done); this plan's count; the README row names the equal-width stack and H2b.
