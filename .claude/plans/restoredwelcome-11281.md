# A restored Kosmos does not open on the welcome (#11281)

**Finished looks like:** a Kosmos whose rooms and settings came back from a personal backup opens on its own board; a new, empty Kosmos still opens on "Welcome to Kosmos".

**Cause.** `firstrun.seen()` reads `first-run.json` in the open Kosmos's data folder. A backup leaves that file out on purpose (#10517), and nothing wrote one for the restored copy.

**Change.** The last step of a finish that put the rooms and settings back (`restoreworld.finishBoard`) writes the new Kosmos's own `first-run.json`, in the form `firstrun.complete()` does. Never over one already there.

**Rejected.**
- Reading the restore's mark (`restored-world.json`) in `firstrun.seen()`: this branch's first version. The mark is written before any file is restored, so a copy whose restore stopped part way also read as set up, and its setup guide could then be made in the folder the finish needs empty (found in review).
- Backing the file up: it is the old computer's state, left out by #10517.

**Not changed:** a company hand-over (it never takes rooms) and a backup without rooms or without settings. They still open on the welcome, which makes the "Getting started" room (`projects.seedWelcomeHome`) and asks who the person is.

**Also affected:** `setup-assistant.armExistingInstall` arms the setup guide at the restored copy's start, as finishing the welcome did; that is wanted, since #10783 does not offer the old guide because "this Kosmos makes its own" (the old guide's folder blocking the new one is #11282). `usage.installDay` counts from the restore.

**Weakest premise:** that nobody needs the welcome in a restored copy. To reach a restore they have already finished setup in this computer's own Kosmos, the AI sign-ins are the computer's, and who they are came back with the settings.

**Copies restored before this ships** still open on the welcome once. Personal backup is not on for anyone yet (#7404).
