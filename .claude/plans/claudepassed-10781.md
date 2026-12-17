# claudepassed-10781: the watch writes claude-passed.json (kosmos#10781 slice 2b, local half)

## Finished looks like
After every turn of the #10779 watch (tools/claude-redraw.js), its state folder holds claude-passed.json:
exactly {"version":"x.y.z"} for the newest version whose full run read every screen, never older than the
file already said. Boards (PR #11335) read the published copy.

## Decided with Baron (m15934, option 1)
The release cut, not the watch, publishes it: the cut copies this file from this Mac at freeze, commits it in
the site's release commit beside latest.json, keeps the published copy on a missing or malformed file, and
refuses a lower version without an explicit override. Those are cut-side, Baron's.

## Not in this branch
release.sh and the freeze script (Baron). The Machine page (slice 3).

## Weakest premise
That "result: read" in the watch's state means a full run judged by main's readers. It does for the job
(tick uses mainReaders); a run by hand writes to by-hand state, never this file.
