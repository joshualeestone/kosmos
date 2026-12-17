# claudepassed-10781: the watch writes claude-passed.json (kosmos#10781 slice 2b, local half)

## Finished looks like
After every turn of the #10779 watch (tools/claude-redraw.js), its state folder holds claude-passed.json:
exactly {"version":"x.y.z"} for the newest version Claude Code's installer has served whose full run read
every screen, taken from the watch's own record each turn (whatever the file held is replaced, with a log
line; with no such version in the record, the file is left alone, and a log line says so each turn, so a
wrong file is not repaired until a version qualifies: the promote's checks are the guard then). Boards (PR #11335) read the published copy. A write
that fails 3 turns in a row is said through the watch's own messages in that turn, then every 6 hours.

Only installer-served versions (review 4): a build seen only on npm's next tag can be withdrawn, and boards
never move back, so passing one could hold every board on a build nobody else gets. "Served" means this
watch once saw it as the installer's current version (review 5): a version is flagged on the first turn the
installer serves it, so one served before this change is flagged once the watch next looks, if still served; a later withdrawal is not undone.

Never older is the promote's job, not this file's (review 2): if the watch's record loses newer versions, this
file names an older one and the promote refuses it with a line (kosmos#11337).

## Decided with Baron (m15934, option 1)
The release promote, not the watch, publishes it (m15938: at the promote, not the cut): it copies this file from this Mac at freeze, commits it in
the site's release commit beside latest.json, keeps the published copy on a missing or malformed file, and
refuses a lower version without an explicit override. Those are cut-side, Baron's.

## Not in this branch
release.sh and the freeze script (Baron). The Machine page (slice 3).

## Weakest premise
That "result: read" in the watch's state means a full run judged by main's readers. It does for the job
(tick uses mainReaders); a run by hand writes to by-hand state, never this file.
