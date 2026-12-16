# A restored Kosmos has its own Kosmos Guide (#11282)

**Finished looks like:** a restored copy with an AI signed in has one working guide; a guide that lost its job on an ordinary computer (#8484) still gets today's answer.

**Cause.** The other computer's guide comes back as a folder. `adoptExisting` finds it, sees no startup job and makes no other; the Restored agents list hides it because "this Kosmos makes its own" (#10783).

**Change.** When a new guide is about to be made, with a model to run it on, a guide folder that came with the restore is moved to `old-guide-<random>` in the restored Kosmos's own folder, and the guide is made under its name. Files the old one made for the person move into the new guide's Files folder. It is that folder only when this Kosmos was made by a restore, the folder has the guide's marker, its startup job is proven absent, and this Kosmos has no record of it. Any doubt keeps today's answer.

**Rejected.**
- Offering the old guide under Restored agents: the guide is meant to be there without the person doing anything.
- Deleting the old folder: it may hold files the guide made for the person.
- Leaving it out of the backup, or out of the restore: copies already made would still be stuck, and its files would be lost to the person.

**Weakest premise:** that the old guide's own notes and Claude session are rarely wanted. They stay in the folder set aside, which no screen shows and no later backup takes.

**Seen on a live board,** on a copy really restored with 0.8.62: the released code answers "refused" and there is no guide; this branch set the folder aside, made the guide, and it started. (Moving its Files was added after that, in review, and is covered by tests.)

**Known and left:** with the agents' folder on another disk than the restored Kosmos's own, the folder cannot be moved and there is no guide, as today.
