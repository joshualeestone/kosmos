---
pre_challenge: true
method: challenge-loop
branch: poolmanifest-10544
diff_hash: 594111d66975faa88505d79b29f0dce803ce8d5c7f213b7597f82fc47f57ab8d
validation: passed (yarn test:pre-pr 861 tests, 860 pass, 0 fail, 1 skipped, rc 0, on 694039eba8)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-31T20:02:16Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes (round 6: 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT; the NIT was fixed in 0cd6d3c971)
**Findings by round:** in the breakdown below.
**Fixed:** every WARNING and CONVENTION, and every NIT | **Accepted residuals:** listed below | **Asked (awaiting user):** 0

Scope: slice b3 of the poolup plan: the manifest's pool list in engine/backupupload.js. uploadManifest sends
pool_count (0 to 1,000,000, only when above 0; a hand-over pack takes none). poolBatchesOf splits an array of distinct
pool names into batches of at most 900 (the 64 KiB signed-body cap; a test fits the largest with a long key).
askManifestPool sends one batch, signed afresh, refusing before sending what the relay would refuse. parseManifestPool
needs pool_count to be the declared count and recorded EXACTLY the count before plus this batch: one batch in flight,
batches share no name, the relay adds a batch all or nothing, so a resent batch (lost answer, replayed re-sign, or the
last batch on a complete list) reads the same. poolListsUsedUp tells the pool-lists 429 from a manifests or bytes 429
by its message. Nothing calls these yet: slice c wires them, and the coordinator's KOSMOS_BACKUP_POOL switch is off.
Stacked on slice b2 (poolext-10544) and b1 (#12045); rebased onto main after both merge.

Validation: yarn test:pre-pr 861 tests, 860 pass, 0 fail, 1 skipped, rc 0, run on 694039eba8.

Every round's fixes were checked with mutants before the next round (red, then restored with cmp clean): the batch
size, pool_count equality, the exact recorded rule and the batch past the count, the body cap, names left, distinct
names, a Set, the hand-over refusal, pool_count only above 0 and at 1,000,000, the 429 status and wording, the
argument guard with answers only it refuses, the complete-list guard, and the last batch resent on a complete list.

### Accepted residuals
- The pool-lists 429 is told apart by the relay's words "pool lists are used up"; a reworded relay message reads as
  overAllowance (today's behaviour), losing only the period mark. A test pins the relay's current sentences.
- A pool-lists 429 from the relay's second check comes after the manifest allowance is spent, while askSigned reads it
  as unknown; #12032's count counts it either way (comment at poolListsUsedUp).
- Slice c must never restart a list from batch 0: the exact rule would read the relay's whole count as wrong (slice
  plan, "For slice c").

### Per-Iteration Breakdown (odd rounds opus, even rounds sonnet)
#### Iteration 1
- (0B 2W 1C 3N, d894031681): recorded at most the count before plus this batch; poolBatchesOf refuses a Set, repeats and bad names; poolListsUsedUp excused (a field of the same name had hidden it); the relay's real 429 sentences in tests.

#### Iteration 2
- (0B 0W 1C 2N, 56800ed503): the slice plan matched to the code; parseManifestPool refuses without a batch size; a test for the 1,000,000 list edge.

#### Iteration 3
- (0B 1W 0C 1N, 8402bf2041): parseManifestPool checks its declared count and count-before; the 429 test sentences carry the relay's suffix.

#### Iteration 4
- (0B 0W 1C 3N, 2ee87a9604): recorded exactly the count before plus this batch; poolCount documented in uploadManifest's options; tests for a batch past the count and a Set.

#### Iteration 5
- (0B 3W 0C 1N, 163669f6b6): guard tests that only the guard can refuse; the guard comment corrected; the last batch resent on a complete list reads complete; poolCount 1,000,000 sent; the slice c note.

#### Iteration 6
- (0B 0W 0C 1N, 0cd6d3c971): a test for an answer that is not an object.
