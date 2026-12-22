# bcparent-11681: page checks are selected by the row a new element lands in

Card: kosmos#11681. Call: Baron, 20:27 CST 12-21 (option 1, select by parent, plus one log line). Built by Mona Lisa.

## Finished looks like

- `tools/bc-pr-select.js`, given #11492's whole range (9541d69937..4af43260b9), selects render-convmode-5624,
  render-dm-sideways-3969, render-dm-chatfirst-718 and render-titletrunc-9608, each with a `parent` reason. Today it
  selects 62 checks and none of the four (measured 12-21 20:50).
- A control diff that adds an element to a row no check names selects nothing by `parent`.
- When a diff adds an id or class that no check names, the selector prints one stderr line naming them and the
  checks it picked by parent ("none" when it picked none), so the run log shows it.
- The stdout contract (`<check>\t<why>` lines) is unchanged; the workflow is not touched.

## Premise, confirmed from the code

Every existing route reads only the diff's +/- lines (`changedLines`), a declared function's body, or page scope.
None reads the element a changed line sits in. #11492's bell used only new names (d-mute, mutebtn), so no route
could reach the four checks that measure its row.

## The rule

For each added page line that opens an element (`<tag` at the start of the line), read the HEAD page, not the diff:
its parent is the nearest line above with less indentation. When that line opens an element too, the row's names
are the parent's own ids and classes plus those of the parent's direct children (the added element's siblings). A
check is selected when one of those names is in its own selectors (`selectorsOf`) or its `Browser-check-surface`
tokens. Reason: `parent <names>`.

Reading the page, not the diff, is what makes an element added far from its container work: the diff's context
never needs to hold the parent.

Fallback (Baron's weakest premise): an element whose parent is not markup (a template literal inside a function,
`card()` in #11492) or a `createElement(` line has no row to read. Then the names come from the whole hunk the line
sits in: id and class attributes, plus `.id =`, `.className =`, `classList.add/toggle(` and `setAttribute('id'|
'class', ...)`. Reason: `parent (hunk) <names>`.

One level only: the row, not every ancestor. Climbing to the panel or the body would select every check that names
a big container on every page change.

## Rejected

- Climbing all ancestors: selects most of the suite on any change inside the detail panel.
- Reading the diff's context lines only: the bell's context held its siblings but not its parent, and a hunk can be
  cut anywhere.
- Options 2 and 3: Baron rejected both on the card.

## Weakest premise

That the page's markup is indented by nesting. A line indented wrongly gives the wrong parent: too few checks (a
miss, as before this change) or too many (PR time, never a wrong verdict).

## The replay (Baron's test, run 12-21 on e7c3681f55)

The 300 newest PRs merged into main since 11-21 (the search API stops at 1000 of the month's 1476), each replayed
over its own range (merge commit back by its commit count, all rebase-merged); 71 touch the page.

| | per page PR |
|---|---|
| checks selected, all routes | 55.6 on average |
| added only by `parent` | 3.4 on average; 18 of 71 PRs add any |
| most added | 43, #11380 (a provider form), mostly through generic classes in its rows (`vh` alone 12) |

The suite has 513 checks, so this is far from "most of the suite every time". Not built: leaving generic utility
classes out of row names, the cheap tuning if PR time ever matters. #11492 itself: 62 before, 77 after, the four
among them.

## What would change my mind

Baron's: if the replay of the last month's page PRs shows `parent` selecting most of the suite every time.

## A child of a big container (review round 7)

An element added straight into `section#panel-detail` read the panel's whole row, 58 names, and
selected 149 checks, 144 by the parent route alone. A row of more than 20 names is now read as a
container, where only the parent's own names count: 93 selected, 88 by `parent panel-detail`. Those 88
name the panel itself, and an element added straight into the panel does change it, so they stay.
93 of 513 is not most of the suite; a replay showing such PRs common would be the reason to go further.
A removed element is not read (Baron's ruling names added and changed ones); the header says so.

## The replay with the final rule (after review round 8)

Same 71 page PRs (the newest 300 merged since 11-21): 54.9 checks selected on average, 2.6 of them by
the parent route alone; 16 PRs gain any, the most is 38 (#11468). #11492 selects 75, all four of its
red checks by `parent`. Markup built mid-line in script now falls back to the whole hunk.
