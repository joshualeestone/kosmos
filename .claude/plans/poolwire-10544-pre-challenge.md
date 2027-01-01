---
pre_challenge: true
method: challenge-loop
branch: poolwire-10544
diff_hash: 2ffeefe1d3de2dccb717c7601ba31d2bcbe599e67d2b76221283c185fb3f8666
validation: passed (yarn test:pre-pr PASSED (125 test files and the gates), rc 0, on 5499345554)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2027-01-01T02:53:30Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes (round 3: 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs, both folded)
**Findings by round:** in the breakdown below; every finding and fix is also in .claude/plans/poolwire-10544.md, at its end.
**Fixed:** every BLOCKER, WARNING and CONVENTION | **Accepted residuals:** the round 2 NITs N2, N3, N4 and N6, left for c2c (where predictFiles gets its first caller), listed in the plan | **Asked (awaiting user):** 0

Scope: slice c2b of the poolup plan (the plan itself converged over 22 plan review rounds): a backup with a pool naming
key builds a stat entry per stored or deterministically skipped file (size, mtime and ctime in ns, inode, scan key, pool
names, sealed bytes), so c3 can predict which files are unchanged. Not wired to a caller yet. New: engine/backuppoolpredict.js
(scanKeyOf, predictFiles), engine/sourcehash.js (the scan rules hash, with the Node version), the scanners' verdict
field, secretmask's knownSetBuilds, the table's peek and statOf, and stripState dropping the new fields.

Validation: yarn test:pre-pr PASSED (125 test files and the gates), rc 0, run on 5499345554.

## Iteration 1 (opus)
0 [BLOCKER], 5 [WARNING], 1 [CONVENTION], 2 [NIT]. Fixed: the advancing-clock test flips by phase, so a push-time clock
read goes red; the unchanged answer really exercised (lastSealed); the unread arm of keptKeysVerdict tested (a RangeError
writes no entry); a round trip over every entry kind, skip records stay { path, why }, a null rules hash end to end, a
rewritten unlisted module keeps its hash; the tag and scan keys cached per known-secrets build (about 5 s and 57 MiB less
at 500,000 files), push compares the build count; a stale comment; the plan's D4 names kind.

## Iteration 2 (sonnet)
0 [BLOCKER], 1 [WARNING], 1 [CONVENTION], 6 [NIT]. Fixed: a set rebuilt between two files keys the second under the new
set (the never-invalidating cache mutant goes red); takeSnapshot's contract names statEntries, statEntriesDropped and the
seams; the 2000 ms margin pinned (a 600 ms mutant goes red); secretmask comments. Left for c2c: N2 (refuse a non-finite
nowMs or floorMs in predictFiles), N3 (the listing's stamp strings, measure in c2c's memory check), N4 (the sourcehash
test's probe file in engine/), N6 (store the table path instead of hashing per call).

## Iteration 3 (opus)
0 [BLOCKER], 0 [WARNING], 0 [CONVENTION], 2 [NIT]. Folded: the single set reload now lands before the second block
(scanLineBlocks pauses before each block; both comments corrected; the no-compare mutant still reds it); the plan's D6
names the volume whose ctime moves only with mtime (FAT, exFAT, some SMB or FUSE mounts) as a residual: a wrong estimate,
never lost data.

Mutants, each red in its own run: verdict 2, predict 7, entries 8, backuprun 1, sourcehash and tag 5, part two 4, review
round 1 three, round 2 two, round 3 one.
