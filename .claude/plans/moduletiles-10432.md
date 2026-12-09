# moduletiles-10432: catalogue modules in the marketplace (kosmos#10432, the page half)

## Finished looks like
With the marketplace on, a person sees the catalogue's modules (CSV Cleaner today) under their own "Modules" heading
inside the marketplace, opens one, and Add takes them through its guided setup to the team step, where the board's
engine half (served in 0.8.54, seen signed in 12-09) makes the agent. The Team screen's menu still lists teams only.

## Why
Seen on the served 0.8.54 (12-09): the board builds a module into an existing and a new project with the catalogue's
text, but the page never asked for `?modules=1`, so no person could reach one. This was planned for after April's
marketplace (#10457, merged 12-08).

## Decisions
- **A separate cache, MARKET_MODULES.** SEEDED_TEAMS also feeds the Team screen's menu, which must stay teams only (the
  card's decision: the menu has no place for a single agent). The marketplace asks `?modules=1` and splits by `kind`.
  It reads again when MARKET_MODULES is null, because the Team screen may have filled SEEDED_TEAMS without modules.
- **Placement: right after Featured, before the team groups.** April's constraint is "inside the marketplace under its
  own heading, never a fourth New Agent tile". Rejected: at the end, below about forty groups of teams, where nobody
  would find it.
- **Copy:** Add says "Add this agent" for a module (a module is one agent), and the setup line says "set it up"
  instead of "set the team up". Everything else reuses April's detail page.
- **Weakest premise:** that the team step and guided setup handle a one-member module as they handle a team. The
  engine half was seen doing so through the same two requests (specs, then agents), but not through the page's own
  team step. What would change my mind: a staging walk where Add on CSV Cleaner does not end with Matilda made.

## Checks
render-marketplace-10403: the new #10432 arm (11 checks a engine) passes in chromium and webkit, 207 of 207; with
main's page it fails (4 FAIL, then stops at the missing tile).

#### Iteration 1
Blind review (Opus, whole branch): no blocker; the Team screen's menu and the path after Add (guidedSetupOpen and
openTeamCreate read the board's /api/teams/seeded/<key>, which serves a module) are right. Taken:
- [IMPORTANT] The arm's menu check proved nothing: switching the marketplace off makes the Team screen read the list
  again, so the menu was teams-only whatever the cache held. Replaced by an assertion on SEEDED_TEAMS and
  MARKET_MODULES; putting modules into SEEDED_TEAMS turns it red in both engines (measured).
- [IMPORTANT] When the Team screen reads the list again (loadSeededTeams), MARKET_MODULES was kept and could go stale.
  It is now cleared there, so the marketplace reads both again.
- [NIT] Modules with no teams showed "Ready-made teams are coming soon." and hid the filter; workflow-only with only
  modules said "No team has a workflow included yet." Both now count modules. New arm, green in both engines.
- Not changed: guided setup and the team step say "team" for a module ("Loading the team..."). That is copy, and it is
  noted for the next copy pass on the card.
render-marketplace-10403: 213 of 213, chromium and webkit.

#### Iteration 2
Blind review (Sonnet, whole branch): CLEAN. Traced every order of marketplace, Team screen and switch moves (a module
can go stale only as long as a team can); a failed read retries and every reader guards a null MARKET_MODULES; catalogue
text goes through esc on every new path; both new arms prove their labels. Its one note (no arm for Team screen first,
then marketplace) was traced in the code and holds; not added.

#### Iteration 3 (the copy pass: the steps after Add speak of one agent)
Blind review (Sonnet, last commit): one real finding, taken. "Open it from the marketplace again to check." was keyed
on one member, so a real one-member team from the Team screen would be sent to a marketplace it never used. It is now
keyed on marketIsModule(TC.key). Noted, not changed: when MARKET_MODULES is null (a failed read, or the Team screen read
the list in between) the loading titles say "team", exactly as before this branch. A stale comment was updated.
teamcreate 407, marketplace 219, guidedsetup 69, all PASS.
