# claudepassed-10781: the watch writes claude-passed.json (kosmos#10781 slice 2b, local half)

## Finished looks like
After every turn of the #10779 watch (tools/claude-redraw.js), its state folder holds claude-passed.json:
exactly {"version":"x.y.z"} for the newest version whose full run read every screen, taken from the
watch's own record each turn (anything else in the file is replaced, with a log line). Boards (PR #11335)
read the published copy. Three failed writes in a row are said once through the watch's own messages.

Never older is the promote's job, not this file's (review 2): if the watch's record is ever lost, this file
names an older version and the promote refuses it with a line (kosmos#11337).

## Decided with Baron (m15934, option 1)
The release promote, not the watch, publishes it (m15938: at the promote, not the cut): it copies this file from this Mac at freeze, commits it in
the site's release commit beside latest.json, keeps the published copy on a missing or malformed file, and
refuses a lower version without an explicit override. Those are cut-side, Baron's.

## Not in this branch
release.sh and the freeze script (Baron). The Machine page (slice 3).

## Weakest premise
That "result: read" in the watch's state means a full run judged by main's readers. It does for the job
(tick uses mainReaders); a run by hand writes to by-hand state, never this file.
