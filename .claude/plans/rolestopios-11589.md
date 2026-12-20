# rolestopios-11589: a role's line in the iPhone marketplace ends with a full stop

Card: kosmos#11589, the iPhone half. The computer half merged as #11593 (`marketSentence` in web/index.html).
Splinter saw it in #11547's iPhone pictures: in Finance, Bookkeeper's line had no full stop while Invoice Reader's and
CSV Cleaner's did.

## The change

- `ios/Kosmos/MarketLogic.swift`: `Market.roleBlurb(_:)` trims the line and adds a full stop unless it is empty or
  already ends in `.`, `!` or `?`, the same rule as the computer's `marketSentence`. `Market.roleItem` builds every
  role item with it, so every marketplace surface that shows a role (category lists, See All, Discover's row, the
  role's own page) reads the item's blurb and gets the stop.
- The catalogue's own single agents and teams are untouched: their items are built from the layout, not from
  `roleItem`.
- `engine/roles.js` and the New agent role picker are untouched: there the blurb is menu text.

## Tests

`ios/LogicTests/market/main.swift`, "the Single agents side":
- the fixture's Bookkeeper blurb is now "Keeps the books"; its item's blurb is "Keeps the books.";
- the Astrologer's blurb ends in "!" and keeps it with no second stop;
- `roleBlurb` of spaces is empty, of " Sorts mail " is "Sorts mail.", of "Why?" is unchanged.

No Swift compile on the fleet Mac: CI's market logic tests (ios/LogicTests/run-market.sh) compile and run these.

## Weakest premise

That every iPhone surface showing a role reads the item's blurb. MarketView shows `item.blurb` in its rows and its
detail; nothing in MarketView reads `NewAgent.Role.blurb` directly (grep). A future surface reading the role itself
would miss the stop.
