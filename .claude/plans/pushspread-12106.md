# pushspread-12106 (kosmos#12106)

## Problem
`listRoots` in engine/backupsnapshot.js appended one root's listing with `out.files.push(...mine)`. A spread passes
every element as an argument; on Node 26.8.1 (measured) 120,000 works and 150,000 throws RangeError. MAX_FILES is
500,000, so one root of 500,000 files made the whole snapshot throw and that person got no backup.

## Change
- Append one element per call (`for (const f of mine) out.files.push(f);`). Same order, same objects.
- New test engine/backupsnapshot-pushspread-12106.test.js: a fake fs (one flat folder of MAX_FILES small files; paths compared after path.resolve so it also holds on Windows) through
  the real walker and listRoots, asserting all MAX_FILES arrive in order with over=false; plus a control that the
  spread form throws on an array that size. Runs in about 4 s.

## Measured
- Fixed code: 500,000 listed, 3.5 s. Old code (origin/main's file swapped in): THREW RangeError; new test 1 pass 1 fail.
- Sibling suites that name listRoots: backupsnapshot 122, statentries-10544 12, statentries2-10544 15, dataexport-10157
  15, all pass.

## Other spreads in engine/ (the card asked for a grep), not changed
100 lines holding `push(...x)` outside tests (108 occurrences): `grep -rn 'push(\.\.\.' engine --include='*.js' | grep -vc '\.test\.js'`
and `grep -rho 'push(\.\.\.' engine --include='*.js' --exclude='*.test.js' | wc -l`. Read the ones whose size a person could control:
- kosmosrefused.js:381 and receipt.js:218 spread one transcript folder's file list (an agent's sessions folder). Would
  need over 120,000 transcripts in one folder; not changed here, noted on the card.
- restorereview.js:76-82 spreads a per-character map of one line, cut to MAX_TEST_CHARS (4 KB) first: bounded.
- backuppoolextend.js:137/141 is capped by EXTEND_BATCH.
- The rest spread short fixed lists (roles, reasons, rows on one page).

## Weakest premise
The engine sweep is a read, not a test: I judged the transcript folders unlikely to pass 120,000 files.
