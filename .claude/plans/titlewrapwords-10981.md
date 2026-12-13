# titlewrapwords-10981: kosmos#10981's check and CSS comment say what is true

Card: kosmos#10981 (merged as PR #10984), follow-up from its review rounds 4 and 6 and the review of #10980's rebase.

## Problem

After #10984 merged, its browser check's README row still said the ordinary-title control "keeps one line" (it was
rewritten to "breaks only at spaces" after Linux CI), and the README, header and W2 label said the project name is
"wrapped" on a phone, where its rule clamps it to two lines. The CSS comment overstated ("ordinary words still break
only at spaces") and named only one of the two other headings the rule reaches.

## Change

- docs/browser-checks/README.md: the row says what W2 and W3 assert.
- docs/browser-checks/render-titlewrap-10981.js: the header and W2's label say the same; W2's phone arm now also
  requires the name in at most two lines, so "clamped" is asserted (mutant without the line-clamp: 3 lines, W2 fails).
- web/index.html: comment only, above `.pjtitle h2`.

## Not done here

The task heading's fixed 20 px line spacing under 22 px text (on the #10981 card): a visual change that needs design
shots and its own review.
