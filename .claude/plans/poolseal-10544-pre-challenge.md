---
pre_challenge: true
method: challenge-loop
branch: poolseal-10544
diff_hash: a1a8428822a93509660603fe8bd99443948d4360c6957e50b5587b85d7b236f2
validation: passed (yarn test:pre-pr PASSED rc 0 (108 test files, 1580 pass, 0 fail, 2 skipped), on e74d307290)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2027-01-02T02:15:53Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5 code review rounds, on top of the plan's own 17 review rounds (the plan converged first, at d93fac6f45)
**Converged:** Yes (round 5: 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs)
**Fixed:** every BLOCKER, WARNING and CONVENTION, and every NIT whose mutant is not equivalent | **Accepted residuals:** two mutants that cannot change an end or a request under the real collaborators (below) | **Asked (awaiting user):** 0

Scope: slice c3a1 of plan poolseal-10544 (kosmos#10544): the module changes, with no production caller yet (c3a2 wires
the caller). backuppoollist.js is new: sendPoolList sends a manifest's pool names in batches through askManifestPool,
classifies a refused answer with listEnd, and on a stale answer runs one forced extend pass per batch. That pass is
charged as the walk's pass is (roomLeft first, then one object a name), gives back what it did not ask, charges a
replayed request twice, and adopts the relay's figure only from a pass that asked something. A second stale on the same
batch demotes and reports the whole batch. askManifestPool and askSigned gain badAnswer, replayed and reached;
extendPass gains force and replayed; the pool table's setPending copies its names; POOL_PASS_ENDS and calleeEnd move
into backuppoolextend.js so the list and the walk read one set.

Validation: yarn test:pre-pr PASSED rc 0 (108 test files, 1580 pass, 0 fail, 2 skipped), run on e74d307290.

## Iteration 1 (opus)
0 [BLOCKER], 0 [WARNING], 0 [CONVENTION], 3 [NIT]. All folded (60bc3a2e9e), including a sub-arm pinning that roomLeft is
judged before the charge test. The reviewer's 25 mutants: 24 red, the survivor pinned by that sub-arm.

## Iteration 2 (sonnet)
0 [BLOCKER], 1 [WARNING], 0 [CONVENTION], 5 [NIT]. W: a failing forced pass's demoted names reaching the answer had no
test. All folded (2efe2c44c1); the five surviving mutants now go red.

## Iteration 3 (opus)
0 [BLOCKER], 1 [WARNING], 0 [CONVENTION], 3 [NIT]. W: the list's own weekly ends (names poolBatchesOf refuses, a pass
that throws) had no test. All folded (b39e9ebfa7); the five surviving mutants now go red.

## Iteration 4 (sonnet)
0 [BLOCKER], 1 [WARNING], 0 [CONVENTION], 4 [NIT]. W: nothing tested that the forced pass gets weeklyCost (the stop
between its two /extend calls). W and three NITs folded (e74d307290); their mutants now go red. NIT 2 (lastAt as a copy)
not armed: roomLeft's charge terms cancel while the charge is at most worstCase, which the charge test keeps.

## Iteration 5 (opus)
0 [BLOCKER], 0 [WARNING], 0 [CONVENTION], 2 [NIT]. Seven of nine mutants red. Accepted residuals:
- lastAt pointing at run.charge instead of a copy: the same end and the same requests; only the sentence can differ
  (STALE_CHARGE_WHY for STALE_ROOM_WHY) after a replay pushes the charge past worstCase.
- askSigned's reached on a parser-refused answer is tested in backupupload.test.js CR (b), with no list arm of its own
  for the replayed-then-moved forced pass.
