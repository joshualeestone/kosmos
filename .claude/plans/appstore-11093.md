# kosmos#11093: the team marketplace as a store (Discover, team branding, detail page with a swim lane)

## Goal
New Agent > Team (with `kosmos marketplace on`) opens a store, from Josh's App Store mock-ups and the #9792 team art:
Discover with editorial shelves, a sidebar of the catalogue's headings, and a team page with stats, its covers, a
swim lane of how the work flows, and its agents with portraits.

## Decisions (and the weakest premise of each)
- Art ships in the app (`web/market-art/<team>-<hero|tile|icon>.webp`, served by a strict `/market-art/` route in
  server.js, 404 for any other name). Weakest premise: a catalogue team added later shows the plain cover until a
  release carries its art.
- The covers were cut from the #9792 picks with their drawn buttons, ratings, setup times, shelf tags, wrong counts
  and unsourced claims hidden, and invented agent names swapped for the catalogue's real ones (done outside the repo;
  only the resulting pictures ship).
- No ratings, hours saved or "most popular": Kosmos has no data for them. The fourth stat is "Waits for you", the
  number of gold boxes in the team's lane, shown only when there is at least one; otherwise "Workflow: Included", because
  finding no sign-off in the agents' lines is not knowing that nothing waits (32 of 37 published workflow teams say their
  human step only in the blurb). A sign-off handed to "whoever you name" is gold, and the You lane says "or whoever you name".
- Editorial shelves are chosen in the page (`MARKET_SHELVES`); a team the catalogue marks `workflow.featured` leads
  the week's covers (keeps #10403's promise).
- The swim lane is drawn only from catalogue data: members' `focus` lines (rule lines starting "Never" dropped) and the
  catalogue's `flowOrder` (member slots in working order; used only when it names every member exactly once, else the
  page falls back to reports first, lead last). A gold "waits for you" box appears only where one sentence of the agent's
  own words names both a sign-off and you (an approver set at setup is someone else). Steps are a line's first sentence,
  never cut at a comma; a line starting "Never" is a rule, not a step.
- Shelf titles: "Staff favorites" and "New in the marketplace" stay (Splinter 11:17: we pick them, and every team is new;
  store copy describes the product being built). "Top 9" became "Nine for Money": "Top" implies a ranking Kosmos cannot back.
- engine/teamseed.js `detail()` passes `focus` (strings only), `flowOrder` and `personSteps` (both validated) through.
- `personSteps` (agreed with Mona Lisa, who writes them for all 37 workflow teams in kosmos-catalogue): a list of
  { from: member slot, does: approve|post|send|sign|decide|pay|file|publish|book, what: 60 chars or less, named?: bool }.
  Kept only if every entry is well formed (else none, as with flowOrder). Where present it is the ONLY source of gold boxes;
  reading the agents' lines stays as the fallback for a team without it. Weakest premise: a box sits under its agent's last
  step, which says who hands it over but not which of that agent's steps; Mona Lisa orders the list by flowOrder.
- Step text speaks to the reader: "the person" becomes "you" and the verb after it takes the "you" form, from a list of
  the catalogue's own verbs (MARKET_YOU_VERB); a verb missing from the list reads wrong until it is added.
- Steps are numbered in reading order (column, then lane), the same in the grid and the phone list.
- Shelf notes are Mona Lisa's copy, and say nothing Kosmos has no data for.
- Art is served with an ETag and no-cache: the names never change, so a release that replaces a picture is seen at once.

## Checks
- render-marketplace-10403.js rewritten for the store layout, keeping every behaviour it guarded.
- engine/teamseed.test.js: focus, flowOrder and personSteps (every bad shape drops the whole list).
- Design shots (mobile-shots.js screens store-*), reviewed by Mona Lisa.
