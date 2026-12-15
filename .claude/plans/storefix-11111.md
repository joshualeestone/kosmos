# storefix-11111: no focus ring on the store's titles, no App Store badge over the store

Card: kosmos#11111 (marketplace on by default). Splinter, 2026-12-14 18:27, from Homer's Windows shots of the store (shot 3, a team's page): two defects to fix before Josh's yes.

## 1. A notched ring round the page title
`#cstep-market-title` (Discover) and `#mk-team-title` (a team's page) carry tabindex -1 and get focus from code when their screen opens, so a screen reader moves to it. Chromium (the Windows app's engine) draws its focus ring on that focus when the last input was a key. Neither is ever a Tab stop, so all of their focus comes from code: `#cstep-market-title:focus, #mk-team-title:focus { outline: none; }` takes away only that ring. Other controls keep theirs.

## 2. The App Store badge over a team's workflow chart
The badge is fixed at the bottom left at 1160 wide and over (with a pointer that hovers); a team's page draws its workflow chart into that corner. The badge already hides wherever something stays in that corner (the one-screen layout, the Tasks Close them bar). It now also hides while New Agent shows the store or a team's page: `body:has(#panel-create:not([hidden]) :is(#cstep-market, #cstep-marketteam):not([hidden])) .sbadge`. The CSS is shared, so the Mac app gets it too; the badge showed there on the same pages.

## Checks
- `render-storebadge-10934.js`: the store and a team's page in New Agent show no badge (both engines); CONTROL: a team page left unhidden while New Agent is closed still shows it. Without the rule the two arms fail in both engines.
- `render-marketplace-10403.js`: with the last input a key, both titles focused from code draw no ring; CONTROL (Chromium): the Add button focused the same way keeps its ring. Without the rule the two title arms fail in Chromium. WebKit draws no ring on a focus from code at all, so there they pass either way.

## Weakest premise
That the two titles are never reached by the keyboard. If one ever becomes a Tab stop, this rule would hide its ring; the checks would not see it, since they focus from code.
