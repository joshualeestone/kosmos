# marketscreen-10403: the marketplace screen (kosmos#10403, slice B)

Stacked on marketfields-10403 (slice A: `teamseed.list()` carries `look` and a `workflow` summary per team;
`detail()` carries the questions). Due end of 12-08 CST.

## What Josh asked for (14:23 and 14:28 on #10403, recorded in the slice A plan)

- No fourth tile. With the switch ON, "Create a Team of Agents" opens the marketplace. With it OFF, that tile goes
  to today's Team step, unchanged.
- One marketplace, every entry a team, sorted by category (the catalogue's heading, `group`), all 77 on day one.
- A team that has a workflow shows a small "Workflow included" tag on its tile; a filter for those; a featured row
  at the top (teams with `workflow.featured`).
- A from-scratch tile inside the marketplace leads to today's Team step.
- `kosmos marketplace on` / `off`, off by default until Josh has seen it on his own Kosmos.

## Pieces

1. **engine/marketplaceswitch.js**, modelled on engine/communityswitch.js: its own `marketplace.json` under
   `store.ROOT`, `read()` gives `{ on, ok }`. Unlike community, NO file reads OFF (Josh's off-by-default), and an
   unreadable file reads OFF with ok:false. Read each time New Agent opens (a GET route), so no restart.
2. **CLI**: `kosmos marketplace on|off|status`, beside the community verb.
3. **Route**: `GET/PUT /api/marketplace-setting` gives `{ on, ok }`; PUT refuses an agent token (the team list itself stays GET /api/teams/seeded).
4. **Page** (web/index.html):
   - The Team tile's click reads the switch; ON opens `#cstep-market`, OFF does what it does today.
   - `#cstep-market`: a from-scratch tile first (opens today's Team step), then the featured row, then one section
     per heading in the catalogue's heading order (seededTeamGroups, #5021), each tile showing the heading's look
     (icon art and colour from names; an unknown name falls back to a plain tile), the label, the blurb, the member
     count, and the tag when `workflow` is present. A "Workflow included" filter.
   - Tiles render from `list()`'s summary only. No `detail()` per tile (round 4 of slice A's review).
   - A tile opens a detail view: blurb, purpose, members, the workflow's promise and question count, and Add.
   - Add: a team with a workflow calls Mona's `guidedSetupOpen(teamKey, onBack)` (#10405), where `onBack` reopens
     this detail view and nothing is made; a team without one calls `openTeamCreate(key)` as today.
     Until #10405 merges, `guidedSetupOpen` is absent and Add falls back to `openTeamCreate`.
5. **Art**: the 16 icon names and 10 colour names from the catalogue builder's lists, drawn in the page's existing
   line style; colours as CSS variables with light and dark values.
6. **Checks**: engine tests for the switch and route; a browser check for the rendered screen (switch on and off,
   featured row, filter, tag, from-scratch tile, unknown icon fallback); the Browser-check trailer on every web/
   commit; design shots (light, dark, desktop, phone) through the design-shots skill before the PR.
7. **Workflow teams behind the switch** (Splinter's catalogue hold, 12-07 15:55): the catalogue publishes a team with
   a workflow under `workflowTeams`, never in `teams` (kosmos-catalogue branch wfteams-10403), because older boards
   list `teams` to every user. `engine/catalogue.js` `readTeams()` adds them only while the switch is on, so with it
   off this board holds exactly what an older board holds, in every reader (list, detail, create, portraits). A bad
   entry (incomplete, a marker or comment, a reused key) is dropped alone. Tests: engine/catalogue.workflowteams-10403
   (off and never set list exactly "teams"; on lists them; a CONTROL that the old format lists a workflow team even
   off). Measured on the real build of wfteams-10403: never set 77, off 77, on 80.
8. **The page's team list follows the switch** (review rounds 4 and 5): a switch answer that differs from the last,
   or cannot be read, marks the cached list stale, and the next screen that opens reads it again. Marked, not
   dropped, so a Team step already showing the list keeps working. Off is the default, so a first answer of off
   marks nothing.

## Rejected

- A fourth tile: Josh's 14:23 change.
- Two shelves (workflows vs teams): Splinter's 14:28 refinement, one marketplace with a tag.
- Calling `detail()` per tile to draw the tag: 77 requests per open; the summary already has it.
- Making the switch an Automation setting on the page: Josh asked for a command, and the page setting can follow
  once he says to turn it on for others (which is also when the Kosmos+ unlock card is due).

- Dropping the cached team list when the switch moves (round 4): the first answer on every page dropped a list a
  Team step could be showing, even with the switch off (round 5).
- Keeping made workflow teams readable by key after the switch goes off (round 6): nothing reads a made team by
  its catalogue key. The only later reader would be the portrait route, and the page copies each portrait into
  the agent's own avatar while the team is made (tcPortrait). A team being made when the switch goes off stops
  there, which is what off means.

## Weakest premise

That 16 icon drawings in the page's existing line style read well enough at tile size without a design pass.
The card says the brand design pass is not in this card, so the fallback is: ship the line icons, put the shots on
the card, and let Josh say if they need a designer.

Second: the switch is read when New Agent opens, and until its answer arrives it reads as off. A person who taps
the Team card in that moment gets the Team step even with the switch on. That is the safe side (off is the old
behaviour), and the next open shows the marketplace.
