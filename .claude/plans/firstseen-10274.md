# firstseen-10274: the project tile's ten are the files Kosmos first saw most recently

Card kosmos#10274. Routed by Splinter 18:38 CST 2026-12-06 (option 2); the plan was posted on the card first.

## Why
Measured on main 79ad71d82b: a file copied into a project folder keeps its source's old modified time, and the tile
(`/api/project/<id>/documents`, no limit, newest 10 by modified time) leaves it out, with a "View All" door that has no
count (#3306). No file time on a Mac can tell that copy apart: change times move in bulk sweeps and on Open (129 of
177 project files share one 10-16 change time), and APFS pulls a creation time back with the modified time (cp -p,
ditto, unzip, clone, touch -t). So Kosmos keeps its own record.

## The change
- engine/firstseen.js: one JSON per project at `<store>/firstseen/<safeKey(id)>.json`, `{ v: 4, root, dirs, seen }`,
  where `root` is the folder's real path: a project repointed at another folder, or its folder renamed, starts again
  as a first look (modified-time order) rather than stamping the whole folder as new.
  owner-only, atomic and flushed (securewrite, as filewriters; listed in records.fsync-5434's writers).
  `stamp(id, names, { readInFull, dirsSeen, root, now })` (now taken before the walk) returns each name's first-seen time. A new name is stamped with
  the time of the look that found it (Splinter: "stamped when a listing runs") only when its folder was read in full
  on the last saved look (`dirs`); otherwise 0, meaning "its modified time" (a project's first
  look, a folder first reached because the walk now gets there, a folder that was unreadable). A recorded name absent this time is
  dropped when its folder was read in full, when a folder above it was read in full without the subfolder on its path
  (folderGone), or when it is stamped 0 (it would be 0 again). Cached in memory by inode, size and time.
  Any trouble returns null. `removeProject(id)` deletes the record; projects.remove calls it (ids are reused).
- engine/projects.js `listFiles`: records which folders it read in full and every subfolder entry it met (so a
  name under a folder that is gone is dropped once a folder above it is read in full); with `opts.firstSeen` (a project id) the
  cut sorts on the later of first seen and modified time, ties by modified time, so a file edited in place still
  rises; with no record, or no option, the modified-time order as before.
- server.js documents route: passes `firstSeen: record.id` only when no `?limit=` was given at all (the tile); any
  `?limit=`, valid or not, is View All or another client's list. View All
  (`?limit=500`) keeps modified-time order, matching its page's sort and its "showing the newest N" line.

## It only orders
Rows and total come from the walk. A record naming a ghost, or missing a file, cannot add or hide a row (tested).
A record that reads but cannot be used (not JSON, another version, wrong shape, too big) falls back for that one
listing and is started again as a first look (tested); only an unreadable file or a failed save keeps falling back.

## Limits (on the card)
- Everything present at the first listing shares one stamp: a file copied in before the tile was ever shown sorts by
  modified time.
- A rename reads as new; a file deleted and restored is new again, and so is a file missing for one look (mid
  replace, or a stat that failed once): it was dropped from a folder read in full, and comes back stamped new.
- A newcomer is stamped when a look finds it. When nobody looked for a while, that is after it arrived, so it sits
  above files edited in the gap; those still show unless ten or more files came in. The other choice (the earlier
  look's time, tried in round 5) hides the newcomer again behind ten edits, which is the card's bug.
- A newcomer in a folder that was not read in full on the look before (a brand-new subfolder, or one past the walk's
  budget) sorts by its modified time, so a copy into a new subfolder can still sit below the ten.
- An agent's Files, View All, the room's change check and find are unchanged.

## Rejected
- Arrival by change time or creation time (measured false on macOS; see the card and PR #10289's plan).
- A count on the tile: reverses Josh's #3306; Splinter put it in tomorrow's note as Josh's to choose.

## Weakest premise
That a per-project record stays a pure ordering aid and never becomes a second source of truth for what exists. The
code reads only the walk's names into it and only its times out of it.

## Validation
- engine/firstseen-10274.test.js: 11 pass. Mutants (each on a copy): ignoring the record reds the report test;
  sorting on first seen alone reds the edited-in-place test; stamping every new name now reds the first-reached
  folder test; pruning regardless of folder reds both pruning tests; no removeProject reds the removal test.
- Review round 1 (Opus) found: edited files no longer rose, the record never pruned in deep or large projects, old
  files first reached by the walk read as new, project ids are reused, the fsync writer list. All fixed as above.
- Review round 2 (Sonnet): a repointed folder stamped everything new (fixed: `root`); the one-look absence (stated
  above as a limit); the repaint stamp missing an order-only change (checked: the stamp hashes the rows after the
  sort, and a mutant without any change keeps the pinning test green, so no change; the test stays as a pin).
  Mutant: no root check reds the repointed-folder test. 13 pass.
- Review round 3 (Opus): names under a deleted folder never pruned (fixed: dirsSeen and folderGone); an unusable
  record fell back for good (fixed: started again); no route test (added server.firstseen-10274.test.js); the
  edited-file test raced a coarse file clock (fixed: its time is set). Mutants, each on a copy: the route never
  passing firstSeen, or always, reds the route test; no folderGone reds the gone-folder test; a broken record left
  as it is reds the broken-record test. 14 + 1 pass.
- Review round 4 (Sonnet): the repointed-folder test compared a JS realpath with listFiles' native one (fixed, for
  Windows short names); the listFiles docblock (fixed). Deferred: stamp copies the record each poll (O(names), a
  few thousand at most in practice); a save that keeps failing retries each poll (returns null, falls back; a
  read-only or full store has bigger problems); both cost only, never order or rows.
- Review round 5 (Opus): a newcomer stamped at the look that found it outranked a file edited after it arrived
  (fixed: stamped with the last saved look's time); names in a folder never read in full could pass MAX_NAMES and
  switch the order off for good (fixed: absent names stamped 0 are dropped; only a top level past MAX_NAMES files
  remains, stated in the module). Mutants, each on a copy: stamping newcomers now reds the edited-after test;
  keeping absent 0-stamped names reds the budget test; freezing `last` at the first look reds the new lower-bound
  test; no folderGone reds the gone-folder test; a cut-short folder counted as read in full reds the budget test.
  The three keep tests now pin names with a real stamp (0-stamped names are dropped on purpose). 16 + 1 pass.
- Review round 6 (Sonnet): `last` moved only on saving looks, so an edit-only project kept an old bound and a copy
  sank (fixed: a no-change look moves `last` in memory); the edited-after test had 10 tied newcomers in 9 slots
  (fixed: 9); `now` taken after the walk (fixed: listFiles passes the time before it); a future `last` (clamped);
  comments. Mutant: dropping the in-memory move reds the new quiet-project test.
- Review round 7 (Opus): a failed READ of the record was treated as bad content and wiped it (fixed: null for that
  look, left as it is); saved stamps ahead of the clock were never pulled back (fixed: clamped and saved); the
  plan missed that `last` hid a newcomer behind edits made while nobody looked, the card's own case. Decision:
  back to Splinter's "stamped when a listing runs" (now), `last` removed, record v4; the round 5 concern (an edit
  in the gap sorts below the newcomer) is the smaller cost and is listed as a limit. Mutants: an earlier stamp
  (now - 1 h) reds the gap test and both later-newcomer tests; no clamp reds the clock test; a read error treated
  as a reset reds the unreadable-record test. 19 + 1 pass.
- pre-pr at d34a3e65 (turn 19:11:03): PASSED.
- pre-pr at 7aaae24d (turn 19:08:06): PASSED, 119 test files and the gates.
- pre-pr at 65f74566 (turn 18:59:10, after the commit): PASSED, 119 test files and the gates.
- pre-pr at cd5c8ac8 (turn 18:53:35, after the commit): PASSED, 118 test files and the gates.
- At 02ce793e (before round 1): pre-pr PASSED (117 test files and the gates).
- engine/projects.test.js 167, web.files-sort-8627 6, windows-tests-1777 31, find-9488 11, and all 8 test files
  naming /documents (server.test.js 370 among them) green.
