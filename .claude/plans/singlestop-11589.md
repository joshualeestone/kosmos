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

- Computer, `web/index.html`:
  - `marketSingles` sends the catalogue agents' lines through `marketSentence`, on a copy, and so does
    `marketShelfTeams` for Discover's Single agents shelf; the team shelves keep the catalogue's words;
  - `openMarketTeam` says a single agent's line as a sentence on its page; a team's page is unchanged.
- iPhone, `ios/Kosmos/MarketLogic.swift`:
  - `sentenced(_:)` copies an item with its line as a sentence; `singleSections` and `discover`'s Single agents shelf list the single agents through it;
  - `pageLine(_:)` is the line on an agent's page: a sentence for a single agent or a role, a team's as written.
    `MarketAgentView` shows it, so a single agent opened from a Discover shelf reads the same as from its category.
- Checks:
  - `render-marketplace-10403.js`: the fixture's catalogue agent line loses its full stop, as the real catalogue's
    has none; the category check now proves both halves of the row; a new check reads the single agent's page.
  - `render-marketplace-10403.js` also reads Discover's Single agents shelf: every line a sentence.
  - `ios/LogicTests/market`: a single agent's line in a category, under Other, on the Discover shelf and on its page;
    a team's page line is as written.

Control: the new desktop check against origin/main's page fails exactly the six #11589 checks (three on each engine).

## Rejected

- Taking the full stop off the roles instead (one line each side). It also makes a category consistent, but leaves a
  role's tile and its page disagreeing, and the page has written these lines as sentences since #11593.
- Changing the catalogue's own text. The catalogue is a separate published repository with its own release, and its
  lines also feed the Teams side, where team lines are not written as sentences.
- Changing the team shelves (Featured, the top shelves, the picked ones). They hold only teams, whose lines are written
  without a full stop. Discover's Single agents shelf is different: it holds single agents and roles, so it is changed
  with the categories (review round 1 found it still mixed).

## Weakest premise

That the iPhone shows the same mix. The pictures that started the card were the iPhone's and showed Invoice Reader
with a full stop; the code reads the same catalogue field unchanged, so I believe those pictures came from a fixture
like the computer check's. The change is safe either way: `roleBlurb` leaves a line that already ends a sentence as
it is.

## Tests

- `NODE_PATH=<pw-runtime>/node_modules node docs/browser-checks/render-marketplace-10403.js`: all checks pass;
  against origin/main's page, the four #11589 checks fail.
- `ios/LogicTests/market` runs in CI (no Swift builds on the fleet Mac).
