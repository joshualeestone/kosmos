# unmanagedsay-8048: say the agents Kosmos did not start (kosmos#8048, slice B)

Stacked on slice A (PR #9545, branch unmanaged-8048): it reads the readings slice A keeps. Merge after #9545.

**Done means:** a person on Settings, AI Models, can see that agents on this computer were not started by Kosmos and that Kosmos cannot move them, how many, and where they are. Nothing new is looked at: the counts come from the readings the usage poll already keeps.

**The change**
- server.js: each Claude row of `/api/accounts?agents=1` carries `agentsHere.outside`, the count of agents read on it that Kosmos did not start (absent when the roster could not be read). The auto-balance block carries `outside: { count, on: { dir: n } }` (null when the roster could not be read; only with the switch on and two or more logins, as the rest of the block).
- web/index.html: an account's own box says "N agents on it on this computer were not started by Kosmos, so Kosmos cannot move them" (or "N more agents on it..." beside its named agents), in place of "Kosmos cannot see any agents on it" when they are all it has (acctAgentsLines). The auto-balance row says "N agents here were not started by Kosmos, so Kosmos cannot move them", and, for each account that is running out (or cannot be used), how many of them are on it.
- docs/browser-checks/mobile-shots.js: a design-shots screen for it (settings-autobalance-outside-8048).

**Rejected:** naming them. The board's own list names each agent; this row's job is to say why the mover leaves them, and 18 names in a sentence is not readable. Writing them into the sweep's record (Splinter's "and the record"): the record says what the mover would do or did, and these agents never enter its decision; a record line per tick would repeat the same fact every ten minutes. Left for a decision if a reader of the record needs it.

**Weakest premise:** that an agent with no Kosmos job is always one "not started by Kosmos". An agent Kosmos started whose job file was since removed by hand reads the same, and the sentence would then be slightly wrong about its history, while still right that Kosmos cannot move it.

**Not covered by a run:** acctUsageHtml itself (it needs most of the Settings page to run); the new lines are in acctAgentsLines, which is run, and the row is pinned to call it. The design shots show the whole row drawn.
