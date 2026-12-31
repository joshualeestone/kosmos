---
pre_challenge: true
method: challenge-loop
branch: poolstate-10544
diff_hash: 1aa0d54b0c737099cbad7ac70840f28fd59a8fc9c42dc448eea93e20d8458b0c
validation: passed (yarn test:pre-pr, 75 files and the gates, 783 pass 0 fail, on b2fb9d227a)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-31T08:24:10Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 13 (0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 8 NITs)
**Fixed:** 12 | **Deferred:** 1 | **Asked (awaiting user):** 0

Scope: slice a1 of the poolup plan (section 1, the STATE FILE pool block, and the poolLeftOut sentence of section 2).
The name table, the readings, rotation and the run acting on poolLeftOut are later slices. The pool switch
(KOSMOS_BACKUP_POOL) stays off by default, so no person's backup reads these fields yet.

Validation: yarn test:pre-pr PASSED on this Mac (75 test files and the gates, 783 pass, 0 fail), run on
b2fb9d227a; the only commit after it adds the plan file. The backup tests by name: backuprun, backupsnapshot,
backupstate-5535, backupstate-7746, personalbackup-7404 and both pool files, 256 pass, 0 fail.

Mutants, each red then restored (cmp clean): rotationOwed on a bad field (3 red), the new epoch's null bucket (2),
a shallow copy (1), newest-8 trim (1), the legacy flag (1), the write's catch (1), strings before patterns (1), the
per-field catch (1, after a getter test was added: it survived at first), poolLeftOut (1), mark keys default null
(1), the rotations sort catch (1).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/backupstate.js writeSteps - poolFieldsForWrite ran outside the catch, so a value no JSON holds (a Symbol) failed the write --> FIXED (2b3b18781e)
- [WARNING] engine/backupstate.js header - said the table reads legacy as UNKNOWN later; the plan takes UNKNOWN at parse, before the first write erases it --> FIXED (2b3b18781e): the header says where it must be judged
- [NIT] engine/backuppool-state-10544.test.js - the copy test could not see shared mark objects --> FIXED (2b3b18781e)
- [NIT] a setMark helper so later slices never append a second mark for a period --> DEFERRED to the slice that writes marks (the plan's d), noted there

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] one throwing value nulled all nine fields --> FIXED (6ac633bae0): a catch per field, and per trim
- [WARNING] poolOf's key check sat outside the key try --> FIXED (6ac633bae0)
- [WARNING] regex tests coerced arrays and objects; an object that cannot become a string threw out of readState --> FIXED (6ac633bae0): strings only
- [NIT] a mark missing some keys cost the whole list --> FIXED (6ac633bae0): unset mark keys are written null
- [NIT] the plan's poolLeftOut flag was not returned --> FIXED (6ac633bae0): writeState returns { poolLeftOut }; acting on it is backuprun's, slice d

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [NIT] forEpoch's member key check coerced --> FIXED (b2fb9d227a)
- [NIT] a new-epoch block copied legacy --> FIXED (b2fb9d227a)
- [NIT] the naming key Buffer is shared --> FIXED (b2fb9d227a): said on copyPool, shared on purpose as before
- [NIT] poolLeftOut untested on the async path and the old left-out cases --> FIXED (b2fb9d227a)

Weakest premise: that no caller relies on writeState throwing for a bad pool block. All five callers in backuprun.js
and tools/companybackup-e2e-8529.js ignore its result and catch its throws (round 3 read each); the change turns a
throw into a block left out, which the plan requires (review 25).
