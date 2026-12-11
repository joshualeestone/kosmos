# kosmos#10715: a marketplace module is one agent, so its setup says so

Found walking #10432 on the staging 0.8.56 build (2026-12-10).

## What changes
1. `#gs-why` (the questions page): for a module, "A few questions first, so the agent starts with what it needs. Your answers are given to it." A team keeps its words.
2. `#gs-later` (questions left for later): for a module, "The agent will ask you one more question once it is working." Not on the card; the same fault in the same function.
3. The Team step's Model label: for a module, "(you can change it later)".
4. Kosmos+ sign-in: 1rem between the address field and "Finish signing in", which touched it. The same room `.plus-si-lead + .frow` already gives.

`marketIsModule(key)` decides, as it does for the other words on these pages (#10432). Each text is set on every open, both ways, because a team can be opened after a module on the same page.

## Not in this change
- The plain square icon on every marketplace tile: nothing sends a `look`. Told to April on #9738.
- The marketplace's own words ("Only teams with a workflow included", "All teams"), which cover both kinds.

## Checks
- `render-marketplace-10403.js`: the questions page, the later line and the Model label for a module, then for a team opened after it, in both engines. Four of the eight fail on main's page: the module ones.
- `render-plus-signin-3478.js`: 10 to 24 px under the address field (16 now, 0 on main).

## Weakest premise
`marketIsModule` reads the list the marketplace loaded. A module opened without that list would read as a team. No way in does that today: a module is only listed in the marketplace.
