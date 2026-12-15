# storefix-11111: no notched ring on the store's titles, no App Store badge over the store

Card: kosmos#11111 (marketplace on by default). Splinter, 2026-12-14 18:27, from Homer's Windows shots of the store (shot 3, a team's page): two defects to fix before Josh's yes. His words: hide the ring on a focus from code; a keyboard focus keeps it.

## 1. A notched ring round the page title
The page focuses New Agent's step titles (tabindex -1) when their screen opens, so a screen reader moves there: `#cstep-role-title` (Role), `#cstep-team-title` (Team), `#cstep-market-title` (Discover) and `#mk-team-title` (a team's page). These four are every title in New Agent the page focuses. Homer's shots showed two of them; review round 3 found the other two, reachable from the store ("Build my own"). After a key (Enter on a card, a tile or a heading), Chromium drew its own notched ring, and WebKit its own as well (measured). That landing is a keyboard user's only mark of where they are, so it is kept, restyled; only the browser's own ring goes:
- `:focus { outline: none; }`: after a click, no ring;
- `:focus-visible { outline: 2px solid var(--label-3); outline-offset: 4px; border-radius: 4px; }`: after a key, the designed ring, as the first-run headings have (`.fr-body h2`). Grey, not the gold of the store's tiles: a heading's ring reads as a place, not a control, as the first-run comment says.

## 2. The App Store badge over a team's workflow chart
The badge is fixed at the bottom left at 1160 wide and over (with a pointer that hovers); a team's page draws its workflow chart into that corner. The badge already hides wherever something stays in that corner (the one-screen layout, the Tasks Close them bar). It now also hides while New Agent shows the store or a team's page: `body:has(#panel-create:not([hidden]) :is(#cstep-market, #cstep-marketteam):not([hidden])) .sbadge`. The CSS is shared, so the Mac app gets it too; the badge showed there on the same pages. Other New Agent screens keep the badge: none draws into that corner as the chart does, and the Role step is checked to keep it.

## Checks
- `render-storebadge-10934.js`: the store and a team's page in New Agent show no badge (both engines). Two CONTROLs: a team page left unhidden while New Agent is closed still shows it, and New Agent open on its Role step still shows it. Without the rule the two arms fail in both engines.
- `render-marketplace-10403.js`: each of the four titles focused after a key (nothing focused, Tab pressed, then the page's focus() call) draws the designed 2px ring in both engines; without the two rules all eight arms see the browser's own ring (auto), and without the designed ring they see none. Focused after a click, no ring: those two arms are labelled regression guards, since neither engine draws a ring after a click with or without the `:focus` rule (measured). The `:focus` rule stays, as in `.fr-body h2`, for an engine that draws one on any focus.
- `render-storebadge-10934.js`: its create-step arm expected "the browser's own ring" on the Role title; it still asserts a ring, now the designed one.

## Weakest premise
That `:focus-visible` after a focus from code follows the last input in the Windows app as it does in Chromium here. The checks run Playwright's Chromium, not the app's own WebView2 build.
