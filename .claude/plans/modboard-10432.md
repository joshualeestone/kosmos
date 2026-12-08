# modboard-10432: modules on the board, the engine half (kosmos#10432)

## Done when
The board reads the catalogue's `modules` list and, for the marketplace only (`?modules=1`), lists each module after
the teams as one agent; opens it and makes it as ONE agent whose skill is its whole instructions; locks it behind
Kosmos+ exactly as a workflow team is locked, before any setup answer is kept; and holds every module back while the
marketplace switch is off. The Team step's dropdown and every team read exactly as before. The page half (the
marketplace tile and the add flow) is a separate change, after April's #10457, so the card stays open.

## Change
- engine/catalogue.js: `moduleProblem` (shape, text limits, a skill of at most 128 KiB, setup questions through
  teamseed.workflowOf, no comment or template marker), `modules()` (by rank; a malformed one left out alone; a key
  published twice left out in every copy; none while the switch is off), `rawModule` (the lock's read: the copy with a
  setup wins), `moduleEntry`, `moduleInstructions` (skill with the name filled in, the running record, the messaging
  block), portraits under slot "module" (only for a key no team has), module portraits kept by prunePortraits.
- engine/teamseed.js: a module read as a one-member team (list with opts.modules, detail, specs), setup wording for an
  agent added on its own (only Kosmos's own sentences), modules sorted last; workflowOf exported.
- engine/plusteam.js: forTeam locks a module from the raw catalogue entry, worded for a module.
- server.js: `?modules=1` on the list route.

## Measured
- 145 tests across the touched suites and the repo guards pass (engine.reachable, fixture-discipline, no-brand-refs,
  no-name-refs, rawwrites); the wider catalogue, roles, projects and marketplace suites 429 pass, 0 fail, 4 skipped.
- Each review fix has a test that fails without it (5, then 2, then 1 of the module tests; the route-level lock test
  fails with the lock freed).

## Known, left (NITs)
- A catalogue may name any role this board knows for a module agent (signed catalogue; low risk).
- list() re-reads modules once per module (small list).
- A module agent title of 81 to 400 characters lists and is refused at create; teams behave the same today.
- specs writes the answers file before create; a later create refusal leaves it (teams the same; a retry reuses it).
