# marketphone-11471: the iPhone half of the marketplace (kosmos#11471)

Josh said "Let's build it" for #11471 on 2026-12-19 at 10:39, relayed by Splinter. Mona Lisa builds the desktop and
PigeonPete builds the iPhone. The split is written on the card.

The branch is stacked on marketlayout-11471, which adds web/market-layout.json and GET /api/market/layout. It rebases onto
main once that branch merges.

## What it does

- New agent reads the board's marketplace switch (GET /api/marketplace-setting). When the switch is exactly on, the
  first screen is the marketplace, at once, and never the old chooser (Splinter 12-19, on Josh's "get rid of that
  screen and just take them straight to the agent marketplace"). The store then reads the layout (GET /api/market/layout)
  and the list (GET /api/teams/seeded?modules=1) together, under its loading mark. Otherwise the first screen stays the
  existing chooser (What would you like to create?). That covers a switch that is off (the default until #11111), an
  older board, and an unread switch. A board that has the switch but predates the layout route answers 404 for the
  layout: that is an older board too, so the store gives way to the chooser rather than a failure Try again cannot mend. Until the switch is on, the only change a person sees is
  a short loading mark (at most 4 s, usually one quick read) before the chooser.
- The marketplace (MarketView.swift), drawn as the approved pictures (Files, marketplace-11471-iphone):
  - a large "New agent" title, and a Teams | Single agents switch;
  - Discover: the layout's shelves in its order, with the covers shelf led by the catalogue's featured teams; the
    single agents row (the catalogue's single agents, then the ready-made roles) with See all;
  - the side's categories as list rows:
    - Teams: the catalogue's headings in one word (teamWords), business then personal, then More for any other kind;
    - Single agents: the layout's categories, each with its single agents and then its roles. Following Mona's point
      2, a role section no category names is listed under More by its own name. Roles with no section, and single
      agents in no category, share one Other;
  - the foot rows: Build my own team (Teams), Build a swarm (Teams, only where swarms are on), Build my own agent
    (Single agents), and Import existing agent.
- A category page lists its agents. A single agent's page shows its icon, name, "Made by Kosmos ·
  <category>" (Mona Lisa: not "Single agent" too, as the person came from that side), its blurb, the role's caution (Mona's point 1: Add skips the old role screen, so the caution shows here,
  before Add), Add this agent, and How it starts (the role's firstAction).
- Add on a role opens Set up your agent with that role chosen. Add on one of the catalogue's single agents, or a tap on
  a team, opens the existing team screen on that one item, without the team list.
- Import existing agent lists the agent files the board finds (GET /api/scan-import). Add to Kosmos reads one
  (POST /api/agent-import-file, which refuses any path its own scan did not offer) and fills the new agent from it as
  Describe it yourself, as the desktop's finishImport does: the role screen opens on the file's instructions, then Set
  up. Nothing is made until Create.
- Art: a team's cover, tile and icon come from the board (/market-art/<key>-<piece>.webp), but only for a key and piece
  the layout names, read once per sheet. A piece that cannot be read draws the team's look: its symbol and colour.
- Mona's point 3: "Module" is shown nowhere. The words are "Single agent" and "Single agents".

- The sheet waits up to 4 s for the switch, with a loading mark, rather than showing the chooser and then swapping it
  for the store. After 4 s, or once the switch is off or unread, it shows the chooser for that sheet, and a later answer
  does not replace it.
- With the switch on, a fresh board answers 503 for the list while it downloads its catalogue: the store asks again
  every 2 s for about 30 s (Market.storeRetries), still loading, once the layout has read. If the layout or the list cannot be read, the store
  says "Kosmos could not load the agent marketplace." with Try again. Rejected: falling back to the chooser (Josh
  wants that screen gone). Weakest premise: 30 s covers a catalogue download on a slow link; past that the person
  presses Try again.
- A team already started keeps its team screen. Tapping another team in the store goes back to the started one, as the
  team list's own guard does.
- The import scan is two-phase, as on the desktop. While it answers `scanning: true`, the phone shows the partial rows
  and asks again, up to 4 more times at 500 ms.
- Decided: the scan can raise macOS's folder prompt on the computer, and from the phone that prompt shows on a screen
  the person may not be looking at. Kept, because the person chose Import, as on the desktop. Rejected: a phone import
  limited to the folders that need no prompt, which would miss the downloaded files the feature is for. What would
  change it: a report of the prompt confusing someone.

- Adding a role clears what an import filled in (name, title, words, provider pick), and only an import's: a person's
  own Describe it yourself words stay, as the role screen keeps them.
- An import opens the role screen with Describe it yourself picked and the file's instructions in its editor, then Set
  up, so the person reads what the agent will be told. The scan's limits are said under its rows, in the desktop's
  words, and a scan cut short by leaving the screen is asked again on the way back.
- An item the board marks `plus` says "Comes with Kosmos+", the desktop's tag: on a single agent's page, and on the
  team screen when the store opened a team (a team has no page of its own on the phone). Decided: the tag only, as on
  the desktop's marketplace; a board without Kosmos+ still refuses at Create, as the old team list's path already does.
  Rejected: a lock or a different button on the phone, which the desktop does not have. Weakest premise: that the
  board's refusal text at Create is clear enough on the phone; a report that it is not would change this.

## Tests

- ios/LogicTests/market (run-market.sh, in ios.yml) covers the switch, the real layout file, which art is asked for,
  the list, Discover's order and titles, both sides' sections (More, Other, one-word names), the absent word Module,
  and import's parsing.
- Mona Lisa's design review (12-19): covers are drawn at their art's usual shape (measured: 37 of 45 heroes are
  1590 x 572, 41 of 44 tiles 720 x 402); a hero is drawn whole, wider at 320 pt, so it no longer loses both ends of its
  headline, and a hero of another shape (accounts-payable's is 1590 x 326) gets a band rather than a cut; a shelf's title lines up with its covers,
  while a grouped list's title stays inset; cover rows run to the screen's edges, so a cut cover reads as more to swipe.
  The shots use a small DEBUG sample list; a real board lists its whole catalogue, as the desktop does.
  Add this agent is the app's own main button (ink tint, card-coloured label, as Sign in again), not a blue one
  (Mona Lisa m16898; the blue was 2.6 to 1 in dark, kosmos#11550).
  The store's pages that scroll (the store, a category, an agent's page, Import) take the app's solid top bar,
  kosmosSolidTopBar(), so no cover shows behind "New agent" (Josh's kosmos#7346 ruling; Mona Lisa m16907).
  Their titles are the small centred (inline) kind, as on every other screen with that bar (Mona Lisa m16932): a large
  title under the solid bar was hidden at rest and left an empty band under Cancel (run 50541253207).
  The title is drawn by the app as the bar's centre item, in the ink colour, by marketBarTitle (New agent, a category,
  Import; Mona Lisa m17015): in run 50555274785 the system's own inline title came out near-white on the light bar at
  the foot of the page. navigationTitle stays, for the back button and to name the bar.
  Drawing it in Palette.primary alone did not fix it: run 50589315182's ink title came out as Palette.primary's dark
  half, exactly 0xf5f5f4, and the system's title in run 50555274785 was pure white. The bar takes the other look from
  what scrolls under it (Mona Lisa m17052, measured from those pixels). So the title's colour is resolved from the
  page's own colorScheme, read outside the toolbar, and handed to the bar as a fixed colour. A cover in the page colour
  was ruled out by the same pixels (a cover cannot be brighter than the bar, and foot-dark's title shows).
  Weakest premise: why the bar flips (the dark Featured banner beneath it) is a guess; the colour match is measured.
  Cancel, in the same bar, is looked at in the next run's pictures.
- ios/KosmosUITests/MarketplaceUITests: five screens (the fifth is the Teams page's foot), light and dark, from a DEBUG sample that reads the repo's own
  layout and art from disk (KOSMOS_SAMPLE_MARKET_DIR). Nothing is bundled into the app. It checks that the page's title is in
  the top bar on the row of Cancel or Back (Teams, Single agents, Finance), that the caution sits above Add, that Add opens Set up your agent, and that Import existing agent sits under Build my own team. Its screenshots are the design shots for Splinter.
  It reads the title's own pixels (assertTitleInk): on light the darkest pixel must be under 0.35, on dark the brightest
  over 0.65, on Teams, Single agents, Finance and twice at the foot (straight after the last swipe, and once the page has
  stopped, foot-settled; Mona Lisa m17015). Measured on run 50555274785's pictures over the title's box: teams-light
  0.00, the near-white foot-light 0.98, so the light check fails that picture and passes the right one.

## Not here

- The marketplace being on by default (#11111) and its Settings switch (#11207).
- Pasting a file on the phone. The phone imports only what the board finds on its computer.
- The desktop (Mona Lisa, marketfront-11471).

## Weakest premise

Nothing here is compiled on the fleet Mac (no Swift there). The first compile is the hosted run. Everything after it
(the logic suite, the UI test, the shots) waits on that run being green.
