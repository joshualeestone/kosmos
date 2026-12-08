# boardbackup-10517: rooms and direct messages in a backup, back on a second computer (slice 1)

**Asked:** Splinter 12-08 12:07, Josh's top ask today (full backups). Card #10517 (Baron's scope). Design: #10517 comment 7526444008.

**Done when:** a backup taken through the real rootsFor and snapshot, restored through the real fetcher, run, sink and finish into a second throwaway Kosmos, shows that Kosmos's own modules the room, its post, a direct message and an attachment; no credential from the same data root is in it; a control without the new root shows none of them.

**Built:**
- engine/backupboard.js: the allowlist (files and folders of the data root that are rooms and DMs), rootFor (plain files only, never a link), allowed (the restore's re-check), repointProjects.
- engine/backuptick.js: rootsFor takes input.board, filtered through the allowlist; inputsHere builds it from store.ROOT.
- engine/backupsnapshot.js: a root that keeps only named files may hold another root when none of its files is inside it (the data root holds each Codex agent's runtime sessions).
- engine/restoreworld.js: finishBoard after workers and projects move; never over a file already there, never into a data folder with rooms, every path re-checked.
- engine/personalrestore.js: passes the finish's `board` on.

**Not in this slice:** settings, the person's record, agent profiles (slice 2); shared rooms' links (bound to the account and computer).
