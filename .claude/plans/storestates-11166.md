# Plan: the marketplace's empty, failed and few-items states (kosmos#11166)

Owner and design decision: Mona Lisa, 2026-12-15. Page only; no route and no catalogue change.

1. A failed read of the teams says "Kosmos could not load the ready-made teams." with Try again, in the store and in the plain Team step. It suggests checking the internet only when the board's own reason does. A catalogue that answers with no teams still reads "coming soon".
2. Under a heading, in the ranked Money shelf and in a team page's "More in", teams with a workflow come first, then the catalogue's rank.
3. When the workflow filter empties a view, one button turns it off in place.
4. A team without a workflow shows no "Setup -" and no "Workflow None": Agents and Category, and Waits for you when its drawing has such steps.
5. On a phone, the initial standing in for a missing portrait is readable in light mode.

Proof: render-marketplace-10403.js (#11166 arms, Chromium and WebKit, desktop and phone), each of 1 to 4 broken on its own and seen to fail; render-newagent-paths-4556.js K5; shots store-fail, store-empty, store-list, store-plain.
