# singlestop-11589: every line in a Single agents category ends with a full stop

Card: kosmos#11589 (claimed by PigeonPete). Follow-up to #11593 (computer) and #11596 (iPhone).

## Why

The look on the served production 0.8.71 board (New agent, Single agents, Finance) showed the 14 ready-made roles
ending with a full stop, after #11593, and the four catalogue single agents (CSV Cleaner, Invoice Reader, Receipt
Matcher, Invoice Chaser) with none. The card's premise was that the catalogue's lines are sentences. They are not:
"Fixes messy exports in one pass" has had no full stop since #11093. So #11593 made the category mixed the other way
round. Its check passed because its fixture gave the catalogue agent a full stop ("Messy in, clean out.") that the
real catalogue does not have.

## The change

A single agent's catalogue line is said as a sentence once, where the catalogue is read, so every place that lists
or shows single agents gets it: a category, Discover's Single agents shelf, an agent's own page, "More single
agents" on that page, and the iPhone's Discover row. Teams' lines stay as the catalogue writes them.

- Computer, `web/index.html`: `openMarketplace` builds `MARKET_MODULES` with each line through `marketSentence`, on a
  shallow copy of the catalogue row (its `look` and `workflow` stay shared; nothing writes to them).
- iPhone, `ios/Kosmos/MarketLogic.swift`: `parseItems` gives a single agent's item its line through `roleBlurb`.
- Checks:
  - `render-marketplace-10403.js`: the fixture's catalogue agent line loses its full stop, as the real catalogue's
    has none. The category check now proves both halves of the row; new checks read the single agent's page and
    Discover's Single agents shelf.
  - `ios/LogicTests/market`: a single agent's line as read, in a category, under Other and on the Discover shelf; a
    team's line as written.

Control: the desktop check against origin/main's page fails exactly the six #11589 checks (three on each engine).

## Rejected

- Sentencing at each list (the first two rounds of this branch). Review round 2 found two lists it missed (the
  iPhone's Discover row, which replaces the shelf's items, and the computer's "More single agents"); doing it where
  the catalogue is read cannot miss a list.
- Taking the full stop off the roles instead (one line each side). It also makes a category consistent, but leaves a
  role's tile and its page disagreeing, and the page has written these lines as sentences since #11593.
- Changing the catalogue's own text. The catalogue is a separate published repository with its own release, and its
  lines also feed the Teams side, where team lines are not written as sentences.
- Changing the team shelves (Featured, the top shelves, the picked ones). They hold only teams, whose lines are written
  without a full stop.

## Weakest premise

That the iPhone shows the same mix. The pictures that started the card were the iPhone's and showed Invoice Reader
with a full stop; the code reads the same catalogue field unchanged, so I believe those pictures came from a fixture
like the computer check's. The change is safe either way: `roleBlurb` leaves a line that already ends a sentence as
it is.

## Tests

- `NODE_PATH=<pw-runtime>/node_modules node docs/browser-checks/render-marketplace-10403.js`: all checks pass;
  against origin/main's page, the six #11589 checks fail.
- Not covered by a check: "More single agents" on a single agent's page (the fixture holds one single agent, so that
  list is empty there). It reads `MARKET_MODULES`, which is where the line is made a sentence.
- `ios/LogicTests/market` runs in CI (no Swift builds on the fleet Mac).
