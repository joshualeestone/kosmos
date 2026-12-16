# A restored Kosmos does not open on the welcome (#11281)

**Finished looks like:** a Kosmos made by a restore opens on its own board; a new, empty Kosmos still opens on "Welcome to Kosmos".

**Cause.** `firstrun.seen()` reads `first-run.json` in the open Kosmos's data folder. A backup leaves that file out on purpose (#10517), and nothing writes one for the restored copy.

**Change.** When the file is absent, `seen()` looks for the mark every restore leaves in the new Kosmos's folder (`restored-world.json`, `restoreworld.RESTORED_MARK`). A real file there means set up, dated from the restore.

**Rejected.**
- Writing `first-run.json` at restore: copies restored before this would still open on the welcome, and the restore's "is this Kosmos still empty" checks would have to allow one more file.
- Backing the file up: it is the old computer's state, left out by the card's own rule.

**Also affected, read:** `setup-assistant.armExistingInstall` now arms the setup guide for a restored copy at board start, as finishing the welcome did; the person's own switch still decides. That is wanted: #10783 does not offer the old computer's guide because "this Kosmos makes its own". A restored copy no longer gets a second Getting started project, which finishing the welcome seeds. A handed-over Kosmos carries the same mark and is treated the same. `usage.installDay` counts from the day of the restore.

**Weakest premise:** that nobody needs the welcome in a restored copy. To reach a restore they have already finished setup in this computer's own Kosmos, and the AI sign-ins are the computer's.

**Seen on the page** (a copy really restored with 0.8.62, its `first-run.json` removed): released 0.8.62 shows the welcome over the board; this branch shows the board; this computer's own Kosmos with setup unfinished still shows the welcome.

**Review:** one blind round (sonnet), no blocker; its warning about the guide is answered above and by a test.
