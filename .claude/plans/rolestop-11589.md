# rolestop-11589: a role's line in the computer's marketplace ends with a full stop

Card: kosmos#11589. Splinter saw it in #11547's iPhone pictures: in a category, Bookkeeper's line has no full stop
while the catalogue's single agents (Invoice Reader, CSV Cleaner) end theirs with one.

## Why

The 35 menu roles in `engine/roles.js` carry blurbs written as menu lines, with no full stop, and those lines are
also shown elsewhere as menu text, so `engine/roles.js` stays as it is. The marketplace mixes them with the
catalogue's single agents, whose blurbs are sentences, and passed the role's line through unchanged.

## The change (computer half; the iPhone half follows #11547)

- `web/index.html`: `marketSentence(s)` trims the line and adds a full stop unless it already ends in `.`, `!` or `?`
  (the same test the seeded-team step uses, `paintSeededTeam`). `marketSingles` builds each role item with it, so
  the category tile shows the stop, and the role's page (`mk-team-blurb`) uses it too.
- The catalogue's own lines are untouched: they already end with a stop, and `marketSentence` leaves those alone (`marketLine`, a different function, still draws a picture tile's "Single agent" line).

## Tests

`docs/browser-checks/render-marketplace-10403.js`, both engines:
- in Finance, the tiles' lines read `Messy in, clean out.|Keeps the books.` (the catalogue sentence keeps one stop,
  the role line gains one);
- the Contract Reader page's line is `Reads contracts.`.

Control: the same check run against main fails both assertions.

## iPhone half

`Market.roleItem` (ios/Kosmos/MarketLogic.swift) exists only on #11547's branch. After #11547 merges, a second PR
gives it the same rule, with a logic test.
