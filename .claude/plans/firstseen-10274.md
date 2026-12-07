# firstseen-10274: the project tile's ten are the files Kosmos first saw most recently

Card kosmos#10274. Routed by Splinter 18:38 CST 2026-12-06 (option 2); the plan was posted on the card first.

## Why
Measured on main 79ad71d82b: a file copied into a project folder keeps its source's old modified time, and the tile
(`/api/project/<id>/documents`, no limit, newest 10 by modified time) leaves it out, with a "View All" door that has no
count (#3306). No file time on a Mac can tell that copy apart: change times move in bulk sweeps and on Open (129 of
177 project files share one 10-16 change time), and APFS pulls a creation time back with the modified time (cp -p,
ditto, unzip, clone, touch -t). So Kosmos keeps its own record.

## The change
- engine/firstseen.js: one JSON per project at `<store>/firstseen/<safeKey(id)>.json`, `{ v: 1, base, seen }`,
  owner-only, atomic and flushed (securewrite, as filewriters). `stamp(id, names, { complete })` returns each name's
  first-seen time; unknown names get now; a project's first listing gives every name `base`. Names gone are dropped
  only after a complete walk. Cached in memory by file size and time. Any trouble returns null.
- engine/projects.js `listFiles`: with `opts.firstSeen` (a project id) the newest-first cut sorts by first seen,
  ties by modified time; with no record, or no option, the modified-time order as before.
- server.js documents route: passes `firstSeen: record.id` only when no `?limit=` was given (the tile). View All
  (`?limit=500`) keeps modified-time order, matching its page's sort and its "showing the newest N" line.

## It only orders
Rows and total come from the walk. A record naming a ghost, or missing a file, cannot add or hide a row (tested).
A broken record is left untouched and the listing falls back (tested).

## Limits (on the card)
- Everything present at the first listing shares one stamp: a file copied in before the tile was ever shown sorts by
  modified time.
- A rename reads as new; a file deleted and restored is new again.
- A removed project's record stays behind (as filewriters' does): names only, owner-only.
- An agent's Files, View All, the room's change check and find are unchanged.

## Rejected
- Arrival by change time or creation time (measured false on macOS; see the card and PR #10289's plan).
- A count on the tile: reverses Josh's #3306; Splinter put it in tomorrow's note as Josh's to choose.

## Weakest premise
That a per-project record stays a pure ordering aid and never becomes a second source of truth for what exists. The
code reads only the walk's names into it and only its times out of it.

## Validation
- engine/firstseen-10274.test.js: 7 pass. Ignoring the record (main's order) reds the report test.
- engine/projects.test.js 167, web.files-sort-8627 6, windows-tests-1777 31, find-9488 11, and all 8 test files
  naming /documents (server.test.js 370 among them) green.
