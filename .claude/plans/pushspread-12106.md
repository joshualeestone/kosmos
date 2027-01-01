# pushspread-12106 (kosmos#12106)

## Problem
`listRoots` in engine/backupsnapshot.js appended one root's listing with `out.files.push(...mine)`. A spread passes
every element as an argument; on Node 26.8.1 (measured) 120,000 works and 150,000 throws RangeError. MAX_FILES is
500,000, so one root of 500,000 files made the whole snapshot throw and that person got no backup.

## Change
- Append one element per call (`for (const f of mine) out.files.push(f);`). Same order, same objects.
- The same one-element-per-push form in restoreworld.js and handoversend.js (see below).
- New test engine/backupsnapshot-pushspread-12106.test.js: a fake fs (one flat folder of MAX_FILES small files; paths compared after path.resolve so it also holds on Windows) through
  the real walker and listRoots, asserting all MAX_FILES arrive in order with over=false; plus a control that the
  spread form throws on an array that size. Runs in about 4 s.

## Measured
- Fixed code: 500,000 listed, 3.5 s. Old code (origin/main's file swapped in): THREW RangeError; new test 1 pass 1 fail.
- Sibling suites that name listRoots: backupsnapshot 122, statentries-10544 12, statentries2-10544 15, dataexport-10157
  15, all pass.

## Other spreads in engine/ (the card asked for a grep)
On origin/main (e9073749b1) 101 lines hold `push(...x)` outside tests (109 occurrences); on this branch 99 and 107, since it
removes two: `grep -rn 'push(\.\.\.' engine --include='*.js' | grep -vc '\.test\.js'`
and `grep -rho 'push(\.\.\.' engine --include='*.js' --exclude='*.test.js' | wc -l`. That grep cannot see splice, unshift
or concat spreads, so `grep -rnE '(splice|unshift|concat)\(.*\.\.\.' engine` was read too.

Also changed, same one-element-per-push form, in the backup, restore and hand-over path:
- restoreworld.js (about line 514): a restore of a backup with no projects.json spread every direct-message file into
  splice(). A snapshot can hold 500,000 files.
- handoversend.js (about line 398): `take` spread every file of one session unit into push().
Neither has a large-input test: building either needs a real data folder or hand-over of over 120,000 files. What
guards them (measured by dropping one element in each new loop): backupboard-10517.test.js went 3 red for the restore
refill (among them "a backup with no list of rooms brings back only the direct messages"), and handoversend-8710.test.js
went 3 red for `take`.

Not changed, and why (read, not tested):
- kosmosrefused.js:381, receipt.js:218 and agentevents.js:1214 spread one agent's transcript folder listing.
- setup-assistant.js:1499/1508 spread link-target lists; chat.js:5901-5906 spread chat rows.
- restoreworld.js:858/910 spread git settings under a byte budget; backuppoolextend.js:137/141 is capped by EXTEND_BATCH.
- restorereview.js:76-82 spreads a per-character map of one line, cut to MAX_TEST_CHARS (4 KB) first.
None of the first three groups has a cap; each would need over 120,000 entries in one folder or one list, which I judge
out of reach in normal use. The others are bounded by a cap or are short lists.

## Weakest premise
The engine sweep is a read, not a test: I judged the transcript folders unlikely to pass 120,000 files.
