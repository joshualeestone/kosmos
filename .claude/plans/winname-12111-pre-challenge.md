---
pre_challenge: true
method: challenge-loop
branch: winname-12111
diff_hash: 6cc4d0c946dda965e186d12524763be3945b27c0ccf332f6f5fabfc9db1e98b3
validation: passed
subdir_audit: passed
timestamp: 2027-01-01T10:50:47Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes. Round 3 (sonnet) found no BLOCKER, MAJOR or MINOR.
**Total findings:** 1 BLOCKER, 1 MAJOR, 6 MINORs
**Fixed:** all; one older non-Windows second-pass case is recorded in the plan as out of scope (Mac and Linux names unchanged by design).

One blind reviewer per round, alternating sonnet and opus, read-only. Focused validation on the final head (9c67775775):
- engine/attachments.test.js, server.roomfiles-12071.test.js, server.attachment-stream-6734.test.js: 46 of 46, with KOSMOS_TEST_WINDOWS_NAMES=0 and =1
- every test file that loads engine/attachments or reads an attached-file path: 34 files, 977 tests, 0 fail, in both modes
- the meta sweep (every test file that lists and reads the tree): 335 files, 8640 tests, 0 fail
- mutants: without the character rule, 2 unit arms and 1 room arm fail; without the second device check, the fuzz arm fails

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 0 MAJOR, 4 MINOR
- [BLOCKER] server.attachment-stream-6734.test.js expected the old Windows form of "record.json." and would go red on the Windows job --> FIXED (d50ee34402: both forms named; an older emoji-length arm found the same way)
- [MINOR] a long device name changed on a second pass --> FIXED (device prefix before the cut)
- [MINOR] CON .txt, CONIN$, CONOUT$ not treated as devices --> FIXED
- [MINOR] ownFile in server.js built the path without the storedAsIs fallback --> FIXED (storedIn)
- [MINOR] a name over 255 UTF-16 units on Windows --> FIXED (240 cap, pairs kept whole)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKER, 1 MAJOR, 2 MINOR
- [MAJOR] the cut or the trailing strip could uncover a bare device name, changed on a second pass --> FIXED (9c67775775: device check again after the strip; seeded 20,000-name fuzz arm)
- [MINOR] the idempotence list could not catch it --> FIXED (inputs added)
- [MINOR] non-Windows safeName already changes on a second pass for some cut names --> recorded in the plan, out of scope (storedAsIs finds them)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** none. No issues found.

### Final ledger
| # | Iter | Severity | Item | Status |
|---|---|---|---|---|
| 1 | 1 | BLOCKER | 6734 arm red on Windows | FIXED d50ee34402 |
| 2 | 2 | MAJOR | device name uncovered by cut or strip | FIXED 9c67775775 |
