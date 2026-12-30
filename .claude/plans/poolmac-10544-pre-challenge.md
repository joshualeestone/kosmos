---
pre_challenge: true
method: challenge-loop
branch: poolmac-10544
diff_hash: 36b89ecd62fc06cfdb10ec29e9d739eda75a7a732c24d4d179db0328feb321d7
validation: passed
subdir_audit: passed
timestamp: 2026-12-30T20:50:25Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4. Reviewers alternated opus, sonnet, opus, sonnet, each a fresh blind agent on origin/main...HEAD.
**Converged:** Yes (round 4: no BLOCKER, WARNING or CONVENTION; two NITs, both fixed).
**Total findings:** 17 (0 BLOCKERs, 5 WARNINGs, 3 CONVENTIONs, 9 NITs)
**Fixed:** 15 | **Deferred:** 0 | **Kept as written:** 2 (NITs, reasons below) | **Asked (awaiting user):** 0

Every fix was checked with a mutant on the real tree that went red before the fix landed, then restored.

#### Iteration 1 (opus)
- [WARNING] FIXED: engine/backupstate.js pool block kept pool names that nothing had uploaded; slice (ii) would read them as "already in the pool" and skip uploads. The block now keeps the key only; slice (ii) designs the index with upload records.
- [WARNING] FIXED (same change): a per-epoch name set capped at MAX_INDEX would fill and stop learning for the rest of the epoch.
- [WARNING] FIXED: tests did not pin what the plan said. Added a real takeSnapshot test (same files, two weeks, two weekly keys, same pool names; control: weekly names differ; a one-chunk file's pool name is its HMAC; a 16-byte key refused), async read and write, a failed snapshot with the pool on. Mutant naming pool chunks with the weekly key went red.
- [NIT] FIXED (same change): the cost of sorting and copying a full name set on every write; gone with the names.
- [NIT] FIXED then removed in iteration 3: a malformed epoch silently left the pool out (poolSkipped).

#### Iteration 2 (sonnet)
- [WARNING] FIXED: engine/backuprun.js the real KOSMOS_BACKUP_POOL switch was untested. A test now runs it unset, "0", "", "true", "1" and " 1 " (mutant "on unless 0" went red).
- [WARNING] FIXED: engine/backupsnapshot.js a reused chunk's pool name was not pinned. A second run that reuses every chunk returns every pool name (mutant naming only uploaded chunks went red).
- [CONVENTION] FIXED: engine/backuprun.test.js comment said names come back into the block; none are kept.
- [NIT] FIXED: engine/backuprun.js stripState now drops poolNames from runBackup's answer.

#### Iteration 3 (opus)
- [CONVENTION] FIXED: engine/backupstate.js file-shape header did not list the pool block (a SECRET kept only in this file) or forEpoch / withPool.
- [CONVENTION] FIXED: engine/backuprun.js runBackup doc did not list deps.pool.
- [NIT] FIXED: poolSkipped could not be reached (backupjob refuses an epoch below 1); dropped.
- [NIT] FIXED: company runs also keep a pool key with the switch on; the plan now says so and that slice (ii) decides.
- [NIT] KEPT: the extra HMAC per chunk with the switch on; the plan states slice (ii) consumes the names.
- [NIT] FIXED: engine/backuppool-10544.test.js chunkName test retitled as the sanity check it is.

#### Iteration 4 (sonnet)
- [NIT] FIXED: engine/backupsnapshot.js takeSnapshot's header contract now names poolNamingKey and poolNames.
- [NIT] FIXED: engine/backuppool-10544.test.js a block with a malformed member key id is dropped (mutant dropping that check went red).

The one survivor mutant in iteration 3 (moving the pool-name add after the objects/pending continue) is equivalent: the first time a chunk appears it always reaches the add, and the Set removes repeats.

Validation: yarn test:pre-pr PASSED (92 test files and the gates), 14:50 CST, log poolmac-10544-prepr.log; the five backup test files 182/182.
