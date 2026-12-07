# marketfields-10403: slice A of the marketplace (kosmos#10403, child of #9738)

Josh's go: 2026-12-07 14:20 CST. Claimed for April by Splinter 14:21. The slice plan is on the card (comment 7495005022).

## Measured first (between 14:22 and 14:23 CST)

- catalogue.json: 768,153 bytes, fetched in 0.28 to 0.40 s, against an 8 MiB cap (MAX_BYTES).
- It holds 154 roles, 77 teams, about 6.3 KB per team. JSON.parse from disk takes 0.7 ms.
- The picker reads the stored copy, and refresh() runs in the background. Pictures already use a sha-pinned, fetched-when-shown path (512 KB cap each).


## Change before building

**CHANGE from Josh at 14:23 (card comment 7495064615, relayed by Splinter at 14:24): NO fourth tile.**
- "Create a Team of Agents" itself opens the marketplace when the switch is on. With the switch off, the Team tile goes to today's Team step unchanged.
- The marketplace shows all 77 catalogue teams on day one, on a Departments shelf. The designed job teams and the 3 contributed ones go on a Ready-to-run shelf as each becomes runnable.
- A "from scratch" tile inside the marketplace leads to today's Team step, so nothing a person can do today is lost.
- For slice A this means a shelf (kind) field per team, and a simple brand for the 77 in the current look: an icon and a colour by category.
- "kosmos marketplace on" stays as designed.
- Splinter's weakest premise (on the card): that the from-scratch tile is as easy to find as today's Team step.

**REFINED by Josh at 14:28 (card comment 7495195639, relayed by Splinter 14:29): NOT two shelves.** One marketplace,
every entry a team, sorted by category. A team carrying a prebuilt workflow shows a small "Workflow included" tag,
with a filter and a featured row at the top. So the field is a property of the team, not a shelf name.

## The call, as built (14:30 onward)

Catalogue (kosmos-catalogue, branch marketfields-10403):
- `group-looks.json`: each team heading gets an `icon` and a `colour`, each a NAME from fixed lists in build.js;
  published as `groupLooks`. The board maps names to its own art and colours; no picture, colour value or address
  is ever in the signed catalogue.
- An optional per-team `workflow` block: `{ promise, setup: [1 to 40 {key, ask, help?, choices?}], featured? }`,
  carried into the entry only when well formed, so the builder's text guards read it.

Board (this branch):
- engine/catalogue.js: `groupLooks()` hands out a copy, `{}` when the catalogue has none. shapeProblem checks
  neither key, as with group (#5021).
- engine/teamseed.js list(): per team, `look` (from its heading) and `workflow: { promise, featured, questions }`,
  each only when well formed. detail(): `team.workflow` with the setup questions (known fields only), or null.
- Tests: a signed catalogue carrying both keys, well formed or not, loads (with a control that a comment inside a
  team still refuses it); each malformed workflow or look is dropped alone.
- Nothing renders yet; slice B is the screen.

## Rejected

- Shelves and a sections list: replaced by the 14:28 refinement.
- A separate marketplace file: a second signature, fetch and freshness rule; the size measurements say one file
  is fine.
- Looks inside team-groups.json: a sibling key leaves that file's shape alone.

## Weakest premise

That the board will have art for all 16 icon names (slice B may trim the list). Then the 40-question ceiling,
which slice D's workbooks test.
