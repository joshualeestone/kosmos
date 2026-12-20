---
pre_challenge: true
method: challenge-loop
branch: latepdf-11583
diff_hash: b9b1f29155cf39e49a479064e0f1fc125393e6273289b9d97e5d7249a12def1f
validation: local only (engine/backuppdf-latepdf-11583.test.js 13/13; backuppdf, backupscan, dataexport, backupsnapshot and backupoffice test files 334/334; web.personalbackup-job-7404.test.js 12/12, on de9c4e0a15); the full suite runs on the PR's CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-20T08:39:29Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes. Round 4 found nothing new.
**Total actionable findings:** 0 BLOCKERs, 3 MAJORs, 6 MINORs (plus NITs)
**Fixed:** 3 MAJORs, 4 MINORs | **Accepted and recorded in the plan:** 2 MINORs | **Asked:** 0

The last tests ran on de9c4e0a15 (the head this proof covers).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 MAJORs, 1 MINOR, 3 NITs
- [MAJOR] a header mention inside the window turned the second look off --> FIXED (189b6f3331): the search starts just past whatever the window found
- [MAJOR] three earlier headers used up the tries --> FIXED (189b6f3331): 16 tries, and the limit is named in the plan
- [MAJOR] no test for the mention-in-window shape --> FIXED (189b6f3331)
- [MINOR] a long prefix stopped the reader before the streams --> FIXED (189b6f3331): the reader is given the bytes from the header on
- [NIT] plan's threading note, comment wording, prefix judged more strictly --> FIXED (189b6f3331); the last by the same change

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 MAJORs, 3 MINORs, 2 NITs
- [MINOR] PDF syntax past the window holding a plain key is now refused where main masked it --> ACCEPTED, recorded in the plan with a test that keeps main's answer as the control
- [MINOR] other late shapes still stored (an embedded file first, encrypted, damaged) --> ACCEPTED as known limits, listed in the plan
- [MINOR] cost of 16 crafted headers on a 64 MB file (3.1 s against 0.9 s) --> recorded in the plan
- [MINOR] no test for a second header still inside the window --> FIXED (dcec110a58)
- [NIT] the #10795 comment and the plan's measured claim --> FIXED (dcec110a58)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 MAJORs, 2 MINORs, 2 NITs
- [MINOR] two bad-position controls could not fail --> FIXED (de9c4e0a15): the start guard now has a control that fails without it; the position checks are measured to make no observable difference, kept as guards and said so in the test and plan
- [NIT] dataexport comment, plan's function signature --> FIXED (de9c4e0a15)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** none. Converged.

### Mutants

Each of these makes a test fail: no second look; any refusal counts; first try only; no guard on laterHeaders' start; search from byte 0; no cap; only when the window found nothing; searching from the window's end after a mention; the whole buffer instead of from the header; a cap of 3.
