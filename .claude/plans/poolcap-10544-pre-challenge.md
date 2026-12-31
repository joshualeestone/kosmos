---
pre_challenge: true
method: challenge-loop
branch: poolcap-10544
diff_hash: e37fa8aa9a7f9beae316a698700460350e9b5d166d24add6a9a6f8f9eb0da503
validation: passed (yarn test:pre-pr PASSED: 77 test files and the gates, 833 tests, 832 pass, 0 fail, on 5a96d6507a)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-31T10:26:18Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes (round 6: 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 0 NITs)
**Total findings:** 20 (1 BLOCKER, 6 WARNINGs, 0 CONVENTIONs, 13 NITs; round 3 had only 2 NITs, which were fixed and re-reviewed)
**Fixed:** every BLOCKER and WARNING, and all NITs but those stated below | **Accepted residuals:** listed below | **Asked (awaiting user):** 0

Scope: slice a3 of the poolup plan (section 1), stacked on slice a2 (pooltable-10544): the name table's CAPS. A
compaction evicts PROVED entries past indexCap plus the stat cache's distinct names (oldest lock first, every seal
kept as a candidate, never a name of the last manifest, the pending manifest or this run's predictions), counts(),
sealCapFor and oldestSealNames for the HEAD pass. The HEAD request, the run's use of these, and rotation are later
slices. The pool switch (KOSMOS_BACKUP_POOL) stays off by default.

Validation: yarn test:pre-pr PASSED: 77 test files and the gates, 833 tests, 832 pass, 0 fail, run on 5a96d6507a.
yarn test:pre-pr was also run on the first draft (e47c806836) and after round 3 (e1a622cb2b), both PASSED, before
any reviewer could miss a repo gate (the lesson of slice a2).

Mutants, each red then restored (cmp clean): the stat names in the cap, distinct (not summed) stat names, each of the
three protected sources, the live keepNames, the protection recheck and its seals, the victim's seals, lock order, the
name tie-break, demotion in memory and its order after the write, the evicted entry's disk form, proved names offered
to the HEAD pass, every yield (counts, oldestSealNames, the victims walk), the heap's replace step and drain order,
counts and oldestSealNames in the queue, skipped stat entries, pending names and keepNames validation (at start and at
the recheck). One redundant evict type check (its mutant survived because the indexCap check already refuses) was
removed rather than shipped untested.

### Accepted residuals
- counts() and oldestSealNames() check no wall-clock deadline: in-memory walks that yield and do no I/O.
- No test can tell leastK's bounded selection from a full sort at test sizes; its order is tested through eviction.
- The protection recheck, the first protected-name set, and the in-memory demotions after the write run in one turn.
- oldestSealNames has no cursor: slice d pages through it (noted in the slice plan).

### Per-Iteration Breakdown (odd rounds opus, even rounds sonnet)
#### Iteration 1
- (0B 4W 2N, 049b8bd589): a name protected during the walk could be evicted (recheck before the write); counts and oldestSealNames answered from a stale table (queued); two full sorts in one turn (leastK); a yield test that could not fail; non-object evict; unchecked pending.names (checked, named in the poolup plan).

#### Iteration 2
- (1B 0W 4N, 46805aeb11): a skipped stat entry (no names) threw in every evicting compaction; recheck skipped when nothing is evicted; tests for a failed evicting write and candidates in the large table; residuals stated.

#### Iteration 3
- (0B 0W 0C 2N, e1a622cb2b): sealCapFor refuses a bad indexCap (a NaN cap is never reached); counts' seals documented.

#### Iteration 4
- (0B 1W 4N, f6e8d193d4): the distinct-name test could not fail on a summed count; keepNames checked and its growth tested; per-name turns; slice d paging note.

#### Iteration 5
- (0B 1W 1N, 5a96d6507a): no test had seals added after the proof (evicted and restored entries now reload whole); keepNames rechecked before the write.

#### Iteration 6
- (0B 0W 0C 0N): No issues found at any severity.

