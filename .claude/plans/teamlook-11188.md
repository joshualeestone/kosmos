# teamlook-11188: a marketplace team you added keeps its look (kosmos#11188)

Part of #9738, Josh's first priority to the end of the year (marketplace).

## Done when
A project and its agents made from a marketplace team carry the team: its icon and a soft wash of its colour on the
project's tile and page, and a small badge of its icon on each of its agents' pictures (cards, list rows, project
members, the agent's page), running, stopped or at a trust prompt. A hand-made project and agent are unchanged. Light
and dark, computer and phone.

## Design
- The record keeps only the team's key (`fromTeam`) on the project and the agent profile; the board reads the name
  and look from the catalogue each time, so a renamed team or new art reaches teams already added.
- A team with its own icon uses it and a colour taken from it; a team without uses its heading's icon and colour.
- A team the catalogue no longer lists keeps its key; the page draws what it has art for, or nothing.
- A single agent added alone from the marketplace (a module) gets no badge and no team line.
- The board keeps a found team's look for 30 seconds (the catalogue read is costly per poll); a refresh or swapped
  catalogue clears it, and a "not found" is never kept.

## Decided without waiting (Josh's 08-31 no-parking rule)
The 12-15 pictures were built as they were; the note on #11188 says what was rejected and what to cut first.

## Files
engine/teamseed.js, engine/create.js, engine/projects.js, engine/status.js, server.js, web/index.html, tests, and
docs/browser-checks/render-teamlook-11188.js plus the screenshot tool's teamlook data set.
