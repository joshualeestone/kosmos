---
pre_challenge: true
method: challenge-loop
branch: runsplit-12108
diff_hash: 862d11effb5ce72f6649592ca1389f52a215de350ad4857ab9ec7c8d2371576a
validation: passed
subdir_audit: passed
timestamp: 2027-01-01T11:03:31Z
iterations: 11
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 11 (iteration 11's first spawn at 04:53 was cut off by a session restart and was spawned again at 04:55 on the rebased head)
**Converged:** Yes
**Total findings:** 21 (1 BLOCKER, 20 WARNINGs, 0 CONVENTIONs, 29 NITs)
**Fixed:** 19 | **Deferred:** 2 | **Asked (awaiting user):** 0

Reviewer models alternated: odd iterations opus (claude-opus-5-5), even iterations sonnet (claude-sonnet-5-6), read from each reviewer transcript. The branch was rebased onto origin/main after #12107 (binjoin-12105, its former base) merged; iteration 11 reviewed the rebased diff origin/main...3cc1dc38ba. Validation ran on the final HEAD (see frontmatter).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] engine/backupscan.js:484 : the stack risk may have moved to the opposite character class (split on non-printables) --> FIXED (runs matched as {8} then *, no split)
- [WARNING] engine/backupscan.js:484 : memory and speed on large random input unmeasured (split builds every short piece) --> FIXED (same commit; measured in the plan)
- [WARNING] test:19 : the control test could not fail against either nearby mistake --> FIXED (control calls binaryClean so an exception cannot pass as a find)
- [NIT] test:25, backupscan.js:483, backupscan.test.js:468 (the #5535 test change was dropped)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
- [WARNING] engine/secretmask.js:237 : FRAGMENT_RUN and the unspaced pattern overflow on one long run the same way --> FIXED in iteration 2, then REVERTED in iteration 3 (see iteration 3); the underlying masker limit is DEFERRED to kosmos#12112
- [NIT] test:13 run length margin (inputs moved to 9 and 12 MiB), test:27 equivalence test

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] engine/secretmask.js:339 : wordLike still open-ended, class not closed --> DEFERRED (secretmask rewrites reverted: making mask() finish on multi-MiB runs costs GBs and can crash the 1 GB scan worker, measured; filed as kosmos#12112, now PigeonPete's)
- [WARNING] engine/secretmask.js:444 : memory of a long spaced line unmeasured and newly reachable --> FIXED (revert removes the new reachability; long line tested with a held secret)
- [NIT] plan:20, test:30, test:38 (test time)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] test:29 : equivalence test compared copied regex literals, never the product code --> FIXED (boundary tests through the product code, one per helper)
- [WARNING] engine/backupscan.js:485 : long single runs up to 64 MiB now reach mask() where main refused them cheaply --> FIXED in iteration 6 (MAX_RUN cap); measured under the worker cap in iteration 4
- [NIT] plan:37, test:39

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] plan:9 : plan claimed an equivalence test that had been replaced --> FIXED
- [WARNING] plan:38 : memory measured only under the export worker's 1 GB cap, not the board thread --> FIXED (board heap measured against main)
- [NIT] plan:4, test:38, test:48, backupscan.js:483

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] engine/backupscan.js:485 : a file main refused quickly can now run the board out of memory --> FIXED (printable run capped at MAX_RUN, 4 MiB)
- [WARNING] plan:36 : cost account incomplete --> FIXED
- [WARNING] plan:4 : plan summary out of date --> FIXED
- [NIT] plan:57, test:43, test:50

#### Iteration 7
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [BLOCKER] engine/backupscan.js:508-509 : capping the joined views refuses a text store that joins into one long line, which main stored (#12105's store test) --> FIXED (only the raw runs views capped)
- [WARNING] engine/backuppdf.js and engine/backupoffice.js : returning false made the readers report a found secret instead of not checked --> FIXED (throw RUN_TOO_LONG)
- [WARNING] test:21-31 : every cap test used a non-media file --> FIXED (media-file cap test)
- [WARNING] plan:22-24 --> FIXED
- [NIT] plan:57-58, backupscan.js:475-481, backupscan.js:507

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 1 NIT
- [WARNING] engine/backupscan.js:491 : the earlier throw lets a key be stored through the kosmos#11583 second look --> FIXED (late PDF whose read stopped is refused; test fails without the fix)
- [WARNING] engine/backupscan.js:495 : the cap also covers the NUL-removed view --> FIXED (stated as the same 4 to 8 MiB trade in the plan, pinned by a test)
- [NIT] plan:41

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] engine/backupscan.js:580-586 : the second-look flag fired only on RUN_TOO_LONG, one of several throws --> FIXED (refuses on any throw from binaryClean during the read)
- [NIT] test (PNG profile view), test:19-20, backupscan.js:490-494

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] engine/backupscan.js:491 : the cap also refuses flat-fill image data, not named in the plan --> FIXED (plan names it, with the cost and test list)
- [NIT] plan:53, plan:72, backupscan.js:585

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
**Converged** : no new actionable findings.
- [NIT] test:93 : require('./backuppdf') loaded inline in the assertion (would still fail, not pass, on a rename)

### Deferred
- The masker's own limit on multi-MiB runs (iterations 2 and 3): kosmos#12112, secretmask.js only, PigeonPete.
- Given up and stated in the plan: a single raw or NUL-removed run between 4 MiB and about 8 MiB, which main checked, is now refused as not checked.
