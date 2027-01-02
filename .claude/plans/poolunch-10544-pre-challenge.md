---
pre_challenge: true
method: challenge-loop
branch: poolunch-10544
diff_hash: f87f44881410473ef7ab84b7a8aafbf40c77c64a76b50f019c0aa8f5af8154f3
validation: passed (yarn test:pre-pr PASSED rc 0 (95 test files, 1213 pass, 0 fail, 2 skipped), on 9879c05b0f)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2027-01-02T10:36:59Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6 plan review rounds, then 2 code review rounds, each alternating opus and sonnet
**Converged:** Yes. Plan round 6 came back 0 B / 0 W / 0 C / 5 N, and code round 2 came back 0 B / 0 W / 0 C / 1 N. That NIT, a doc sentence, is folded.
**Fixed:** every BLOCKER, WARNING and CONVENTION | **Accepted residuals:** none beyond the plan's stated premises | **Asked (awaiting user):** 0

Scope: slice c3b of kosmos#10544, the pool run's UNCHANGED answer.
- **Step 3b:** runs after steps 2 and 3 and before the bucket and the re-gate. It computes the pool hash once. If the hash equals lastSealed and no name was demoted this run, it writes only the stat cache and answers ok with end `unchanged`: no seal, no grant, no PUT and no /manifest-pool.
- **The period** is added to poolContentHash, so last week's hash can never give this week an unchanged answer.
- **The four hashed fields** are built once, and both the hash and step 6's manifest use them.
- **poolStatWrites** is lifted and shared by the complete and unchanged paths. c3a3's M2c pins stay green.
- **Pool mode** accepts lastSealed and still refuses a hand-over.
- No caller passes input.pool yet (slice d), so nothing changes in production.

Validation: yarn test:pre-pr PASSED rc 0 (95 test files, 1213 pass, 0 fail, 2 skipped), run on 9879c05b0f.

## Plan rounds
- **r1 (opus), 0/7/0/5:**
  - a re-PUT name still answers unchanged, since the relay lists by pool key (item 8, U7);
  - checks that could not fail;
  - line references.
- **r2 (sonnet), 0/2/0/6:**
  - the period added to the hash (item 9, U8);
  - the no-entry path.
- **r3 (opus), 0/3/0/5:** the rebase onto c3a3, with the lift kept line by line for the M2c pins.
- **r4 (sonnet), 0/1/0/2:** an unchanged answer keeps a different period's `sealed`.
- **r5 (opus), 0/3/0/7:** bucketPrefix stays null on unchanged, and slice d reads null as "no bucket known".
- **r6 (sonnet), 0/0/0/5:** converged. Its NITs were folded at implementation, including U5 (d).

## Code rounds
- **Build:** 38 mutants, all red.
- **r1 (opus), 0/3/0/1:**
  - poolCount and the skipped fields were untested on unchanged;
  - the duplicated hash input is now one shared object, with U9 for unlisted skips;
  - 6 mutants red.
- **r2 (sonnet), 0/0/0/1:**
  - 7 new mutants, all red;
  - step 6 sees what 3b hashed;
  - a complete run's sealed plaintext is unchanged.
