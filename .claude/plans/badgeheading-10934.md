# badgeheading-10934: the keyboard-close focus steps are each tested (task 62 of Fleet Builders, from PR #10990)

## Problem
PR #10990's last review left the step-heading step of a keyboard close untested (no arm could fail), plus nits.

## Change (tests and comments only; web/index.html changes only in a comment)
- render-storebadge-10934: a create-step arm (Create's second step) expects #cstep-role-title, with the browser's ring.
- web.storebadge-10934.test.js: the fake answers the real selectors; cases for a heading, a hidden heading, a shown lit
  tab and a lit tab not on screen; preventScroll asserted for the heading and the first control.
- The check's media lookup also matches 1160px; comments made true.

## Not done here
Round 7's cosmetic nits and the store-badge trademark lines: task 62.
