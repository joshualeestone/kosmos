# kosmos#10715: a marketplace module is one agent, so its setup says so

Found walking #10432 on the staging 0.8.56 build (2026-12-10).

## What changes
1. `#gs-why` (the questions page): for a module, "A few questions first, so the agent starts with what it needs. Your answers are given to it." A team keeps its words.
2. `#gs-later` (questions left for later): for a module, "The agent will ask you one more question once it is working." Not on the card; the same fault in the same function.
3. The Team step's Model label: for a module, "(you can change this later)", as on the one-agent form.
4. Kosmos+ sign-in: `var(--space-5)` between the address field and "Finish signing in", which touched it. `#s-sec-plus .field + .frow` gives the other steps that room; here `#plus-si-bought` sits between the two. Only while the field shows: the row stays when the button is hidden, and would add blank space.
5. The page's own "we could not load that team" under a failed load, in both steps, says "that agent" for a module.

`marketIsModule(key)` decides, as it does for the other words on these pages (#10432). Each text is set on every open, both ways, because a team can be opened after a module on the same page.

## Not in this change
- Older team words a module can still meet, all about a failure or a second add while one is running: the server's own sentences (`engine/teamseed.js` `CHANGED` and "there is no prebuilt team called", `server.js` "we could not load that team"), and the Team step's "You can make another team once it finishes" "then opening the team you picked", "Kosmos could not prepare the team", and "Kosmos could not read this team just now" on the module's own page.
- The plain square icon on every module: `engine/teamseed.js` `list()` gives a team its group's `look` but never gives a module one. Told to April on #9738.
- The marketplace's own words ("Only teams with a workflow included", "All teams"), which cover both kinds.

## Checks
- `render-marketplace-10403.js`: the questions page, the later line (one and several) and the Model label for a module, then the same words for a team opened after it, in both engines. On main's page the module ones fail and the team ones pass.
- `render-plus-signin-3478.js`: 10 to 24 px under the address field (12 now, 0 on main), and none from that row while the field is hidden.

## Weakest premise
`marketIsModule` reads the list the marketplace loaded. A module opened without that list would read as a team. No way in does that today: a module is only listed in the marketplace.

## Other checks that read these parts of the page
Run on this branch, all passing with no change needed: `render-plus-company-5628.js`, `render-plus-computer-name-5995.js`, `render-plus-signin-enter-0929.js`, `render-plus-asks-signin-4610.js`, `render-plus-bought-4756.js`, `render-guidedsetup-10405.js` and `render-teamcreate-4557.js`. The team's words are the same, and the new rule moves only the row under the address field.
