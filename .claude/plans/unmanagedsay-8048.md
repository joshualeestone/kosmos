# unmanagedsay-8048: say the agents Kosmos did not start (kosmos#8048, slice B)

Stacked on slice A (PR #9545, branch unmanaged-8048): it reads the readings slice A keeps. Merge after #9545.

**Done means:** a person on Settings, AI Models, can see that agents on this computer were not started by Kosmos and that Kosmos cannot move them, how many, and where they are. Nothing new is looked at: the counts come from the readings the usage poll already keeps.

**The change**
- server.js: each Claude row of `/api/accounts?agents=1` carries `agentsHere.outside` and `outsideUnread`, the agents read on it that Kosmos did not start and how many are not read yet. The auto-balance block carries `outside: { count, on: { dir: n }, unread }`. Both only where the read itself runs (outsideReadRuns, the one gate the usage poll's timer also uses: live, the poll live, auto-balance on), so nothing is shown that nothing keeps current; absent there, and when the roster could not be read (null in the block), the page is as before this card.
- web/index.html: an account's own box says (acctAgentsLines) "N agents on it on this computer were not started by Kosmos, so Kosmos cannot move them" (or "N more agents on it..." beside its named agents), in place of "Kosmos cannot see any agents on it" when they are all it has (acctAgentsLines). The auto-balance row says "N agents here were not started by Kosmos, so Kosmos cannot move them", and, for each account that is running out (or cannot be used), how many of them are on it.
- docs/browser-checks/mobile-shots.js: a design-shots screen for it (settings-autobalance-outside-8048).

**Rejected:** naming them. The board's own list names each agent; this row's job is to say why the mover leaves them, and 18 names in a sentence is not readable. Writing them into the sweep's record (Splinter's "and the record"): the record says what the mover would do or did, and these agents never enter its decision; a record line per tick would repeat the same fact every ten minutes. Left for a decision if a reader of the record needs it.

**Weakest premise:** that an agent with no Kosmos job is always one "not started by Kosmos". An agent Kosmos started whose job file was since removed by hand reads the same, and the sentence would then be slightly wrong about its history, while still right that Kosmos cannot move it.

**Not covered by a run:** acctUsageHtml itself (it needs most of the Settings page to run); the new lines are in acctAgentsLines, which is run, and the row is pinned to call it. The design shots show the whole row drawn. On the server, outsideAgentsView and the gate are run; the two call sites in the accounts route are pinned by their source only (the route needs live readings a test board does not have), so an argument swapped inside an unchanged-looking call would pass.

## Review round 1 (opus): 1 important, 7 minor; 6 taken, 2 named
- Taken (important): the record's "Kosmos moves them itself" followed the new lines, so "them" read as the agents Kosmos cannot move. The lines are in their own box after the record (#ab-outside).
- Taken: said only where the read runs (old readings were shown in the present tense with the switch off); an agent not read yet makes an account's list "may be short", and with none named the box says "There may be more on it that Kosmos could not check" instead of "could not check which agents are on it" beside a count of them; a model's limit is named; "Kosmos has not read which account N of them are on yet", so the per-account numbers are not read as the whole; the gate pinned by a test.
- Named: "here" in the row and "on it on this computer" in the box (style). An agent on no Claude login counts in the total and on no account.
- Mutants: 10 of 10 red.

## Review round 2 (sonnet): 0 important, 3 minor; converged
- Taken: this plan now says the gate and that the route's call sites are pinned by source only.
- Named: the total and the per-account numbers can differ by the agents on no login; harmless, and the unread line covers the rest.
