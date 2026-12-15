# storefix-11111: no notched ring on the store's titles, no App Store badge over the store

Card: kosmos#11111 (marketplace on by default). Splinter, 2026-12-14 18:27, from Homer's Windows shots of the store (shot 3, a team's page): two defects to fix before Josh's yes. His words: hide the ring on a focus from code; a keyboard focus keeps it.

## 1. A notched ring round the page title
The page focuses New Agent's headings (tabindex -1) when their screen opens, so a screen reader moves there. There are six, read from the page: `#cstep-role-title` (Role), `#cstep-team-title` (Team), `#cstep-market-title` (Discover), `#mk-team-title` (a team's page), `#tc-title` (team setup, after Add) and `#gs-title` (getting started). Homer's shots showed two; review rounds 3 and 4 found the rest, all reachable from the store. After a key (Enter on a card, a tile, a heading or Add), Chromium drew its own notched ring, and WebKit its own (measured). Splinter's rule: a focus from code hides it, a keyboard focus keeps it. So:
- `:focus { outline: none; }`: after a click, no ring;
- `:focus-visible { outline: none; text-decoration: underline 2px var(--label-3); text-underline-offset: 6px; }`: after a key, a grey underline under the words.

Mona's ruling on the PR (via Splinter, 12-14 19:26): the first version, a 2px ring round the heading box, read as a text field; a yes if the ring fits the words (width: fit-content) or becomes an underline, my choice. I chose the underline: fit-content changes the layout of six headings (a centred one moves, a long one wraps differently); an underline follows the words on every line and moves nothing.

Decided, against two precedents: `#gs-title` had `:focus { outline: none }` (#10405) and first run turns its heading ring off (`#firstrun .fr-body h2:focus-visible`), so both drew nothing even after a key. I folded `#gs-title` into the rule, so a keyboard user landing there now sees the ring; a mouse user still sees none, which was #10405's concern. First run is not New Agent and is left alone. What would change my mind: a design ruling that headings never draw a ring.

## 2. The App Store badge over a team's workflow chart
The badge is fixed at the bottom left at 1160 wide and over (with a pointer that hovers); a team's page draws its workflow chart into that corner. The badge already hides wherever something stays in that corner (the one-screen layout, the Tasks Close them bar). It now also hides while New Agent shows the store or a team's page: `body:has(#panel-create:not([hidden]) :is(#cstep-market, #cstep-marketteam):not([hidden])) .sbadge`. The CSS is shared, so the Mac app gets it too; the badge showed there on the same pages. Other New Agent screens keep the badge: none draws into that corner as the chart does, and the Role step is checked to keep it.

## Checks
- `render-storebadge-10934.js`: the store and a team's page in New Agent show no badge (both engines). Two CONTROLs: a team page left unhidden while New Agent is closed still shows it, and New Agent open on its Role step still shows it. Without the rule the two arms fail in both engines.
- `render-marketplace-10403.js`: the list of New Agent headings with tabindex -1 is read from the page and must be the six the rule names, so a seventh fails. Each, focused after a key (nothing focused, Tab pressed, then focus()), is underlined (2px) with no ring, in both engines; without the rules every key arm sees the browser's own ring (auto), and without the underline all twelve fail. Each key arm also needs words in the heading and a width on screen (team setup and getting started are filled in by code, so the check gives them a team's name first), since an empty heading's underline draws nothing. Focused after a click: no ring and no underline. Those arms are labelled regression guards: neither engine draws a ring after a click with or without the `:focus` rule (measured), but an underline that drew on a click too fails them in both engines (measured). render-guidedsetup-10405 and render-teamcreate-4557 still pass.
- `render-storebadge-10934.js`: its create-step arm expected "the browser's own ring" on the Role title; it now asserts the underline (without it, both engines fail).

## Weakest premise
That `:focus-visible` after a focus from code follows the last input in the Windows app as it does in Chromium here. The checks run Playwright's Chromium, not the app's own WebView2 build.
