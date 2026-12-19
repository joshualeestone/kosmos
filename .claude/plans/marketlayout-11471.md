# marketlayout-11471: the marketplace layout as one served file (kosmos#11471)

## Why

Josh said "Let's build it" for #11471 (12-19 10:39). Mona Lisa builds the desktop and PigeonPete the iPhone. The
marketplace's lists lived only as constants in web/index.html, which the iPhone cannot read. Mona agreed (m16854) that
PigeonPete owns one file, its route and its test. She leaves web/index.html to her branch: the page keeps its constants,
and her PR adds a test that fails when they differ from this file.

## Change

- `web/market-layout.json`, generated from the desktop's own constants so nothing is retyped:
  - `shelves`: `MARKET_SHELVES` from main, with Mona's two changes ("{n} for Money" -> "{n} for Finance", "Modules" ->
    "Single agents");
  - `art`: `MARKET_ART` from main;
  - `teamWords` and `singleCategories`: `MARKET_TEAM_WORD` and `MARKET_SINGLE_CATS` from the mkpics-11471 prototype
    (local branch, commit 12f4cc5e44; not on main, which is why Mona's equality test is what holds them from here).
- `GET /api/market/layout` (server.js) reads the file on each request and serves it as JSON. If the file cannot be
  read or parsed as an object, it answers 500.
- A server.test.js test checks that:
  - the route serves the file unchanged, and answers HEAD with 200;
  - shelf ids are unique, and each kind is one the clients draw;
  - every art entry has its cover and tile in web/market-art/, and its icon exactly when the table says so;
  - every category name is one word;
  - every team or single agent a shelf or a category names is in the art table;
  - single-agent category names are unique, and each uses an icon and a colour from lists copied into the test from the
    page's MARKET_ICONS and MARKET_COLOURS (a copy: Mona's index.html branch adds the test that reads the page itself).

## Not here

- web/index.html: Mona's branch (marketfront-11471).
- The iPhone screens: PigeonPete's next branch (marketphone-11471), which reads this route.

## Weakest premise

That the clients agree on what each shelf kind means. The file says which kinds exist, not how each one is drawn. The
desktop's drawing is the reference, and the iPhone follows its pictures.
