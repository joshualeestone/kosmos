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
miss, as before this change) or too many (PR time, never a wrong verdict). Measured below on the last month of page
PRs.

## What would change my mind

Baron's: if the replay of the last month's page PRs shows `parent` selecting most of the suite every time.
