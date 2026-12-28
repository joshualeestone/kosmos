# dlnames-11943: `kosmos agent delete-leftovers "<name>" ... [--yes | --list]`

Card: kosmos#11943. Spec comment 8160004709; Homer's read 8159984327 (114 removed agents on the Windows box, 110 made by
the V2 check, 4 made by a person that must never be touched).

## The call
Names on the existing verb narrow the run to those removed agents, each through the board's own plan and confirm
(GET then DELETE /api/agent/<name>/leftover). The exact name is used first, else (not with --yes) the one name that differs only in case;
several case-blind matches are ambiguous. With --yes only the exact name picks an agent, because there a whole leftover goes
with no question and a case-blind match could land on a person's agent whose name differs only in case (review 1). Any name that is not a removed agent refuses the whole run with exit 2 before
any plan or DELETE. A shown name (shownAs) is never taken as the name, since shown names can repeat; when one matches,
the refusal gives the name to use (review 2). With --yes, a name that is also how a different removed agent is shown is refused,
naming the other, so a rename collision cannot send the wrong whole leftover (review 4). With --yes, a plan the engine resolved to
another spelling (realCaseName, on a case-blind disk) is not deleted; it is reported as not offered (review 5). With names, --yes deletes the whole leftover; without names, --yes keeps the old startup-job-only rule.
Plans that ask for the name to be typed are still left for the board. Both CLIs (install/kosmos, tools/windows/kosmos-cli.js);
no engine or route change.

## Rejected
- A separate `kosmos agent delete <name>`: a second path to the same plan, with its own words and checks to keep in step.
- Pattern matching (`v2*`): a pattern is exactly what could catch a person's agent.
- Deleting the task at removal: Restore switches the task back on, so removal would stop being reversible.

## Weakest premise
Named --yes relaxes the old rule that a full delete (which retires the agent's community account and tokens for good)
needs a person at a terminal. Accepted because each agent is named one by one by the caller who made it. Also: the V2
check must know the exact names it made. Nothing checks that the caller made the agents it names (the board records no
maker), so the person-made removed agents are protected only by never being named; review 7 raised this again and it
stays the accepted trade.

## Tests
cli.agent-delete-leftovers-8547.test.js, both CLIs: named --yes deletes only those agents (full leftover included) and
reads no other; an unknown name exits 2 with no plan or DELETE (control: a known name deletes); case-blind single match;
--list with names; without names the old rule holds; with --yes a case-blind name is refused (control: the exact name
deletes); the ambiguous case; ".", ".." and "" refused before any request; the no-terminal hint with names says --yes
deletes the whole leftover; a named --yes still leaves a typed plan for the board; a shown name is refused with the name
to use (control: that name deletes); a name with a line break is refused before any request, and the first bad word in
order is the one named (review 3); with --yes a name that is also another's shown name is refused (control: --list
takes it); with --yes a plan resolved to another spelling is not deleted (control: --list shows it); a repeated name or two spellings of
one agent is planned and deleted once; the first bad word wins in either order. All on both CLIs. A name now costs one GET /api/removed before it can be refused, so an
unreachable board answers 1, not 2. The two old arms that refused `tasky --yes`
as an extra word now use an unknown name. Mutation: disabling either CLI's filter, or its --yes exact-name rule, fails only that CLI's arms; dropping the
Windows path-step guard fails its arm; dropping either CLI's shown-name refusal fails only that CLI's arm, and so does dropping either line-break refusal or either name-and-shown refusal, or either re-spelled-plan refusal; dropping either CLI's name dedupe fails
that CLI's arm. 51/51.
