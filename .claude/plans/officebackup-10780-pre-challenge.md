---
pre_challenge: true
method: challenge-loop
branch: officebackup-10780
diff_hash: 11bc69c3aa083db9d6e0636af574a6e3e8d4e8242292eecc5296ded0d6d4b370
validation: passed (focused: 787 of 787 tests across every changed test file plus backupscan, dataexport, backup, personalrestore and attachments tests; browser-check gate rc 0; surface gate rc 0. No whole-suite local run, per Splinter 11-30; CI runs the suite)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-11T11:14:16Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes. Round 8 raised no NEW finding after dedup: its four WARNINGs repeat ledger rows 2, 8, 22 and 23.
**Total findings (actionable):** 23 (5 BLOCKERs, 16 WARNINGs, 2 CONVENTIONs), plus NITs listed below
**Fixed:** 19 | **Deferred:** 4 | **Asked (awaiting user):** 0

Origin column: every row is recorded BRANCH, the fail-safe value. The blame lookup was not run per finding in
this loop, so no row is claimed SELF. Self-generated per iteration is therefore "not looked up".

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs
**Self-generated:** not looked up (recorded BRANCH)
- [BLOCKER] engine/backupoffice.js - a compressed part (gzip, zlib, xz, deflated PDF) inside a package was taken unread --> FIXED (bd21f2ba30)
- [WARNING] engine/backupoffice.js - CPU/thread cost of large text parts --> FIXED (bd21f2ba30, text budget)
- [WARNING] engine/backupoffice-10780.test.js - mimetype test pins an exact string --> DEFERRED: the pin is the intended contract
- [WARNING] engine/attachments.js - room poll does file I/O per attachment --> FIXED (bd21f2ba30, one stat)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 2 WARNINGs
**Self-generated:** not looked up (recorded BRANCH)
- [BLOCKER] engine/backupoffice.js - folder entries could carry bytes that were never scanned --> FIXED (e84eac2196)
- [WARNING] engine/backupoffice.js - thread blocking on the backup path --> FIXED (e84eac2196)
- [WARNING] engine/backupoffice-10780.test.js - info:true path untested --> DEFERRED: covered by a killed mutant
- poll caching: duplicate of iteration 1

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs
**Self-generated:** not looked up (recorded BRANCH)
- [BLOCKER] engine/backupoffice.js - text holding the masking placeholder could hide a key --> FIXED (f9781adc02)
- [WARNING] engine/backupoffice.js - encrypted OLE / ODF named as damaged, not password protected --> FIXED (f9781adc02)
- [WARNING] engine/backupoffice-10780.test.js - budget test control did not discriminate --> FIXED (f9781adc02)
- [WARNING] engine/backupoffice.js - total cap above the backup's own one-file cap --> FIXED (f9781adc02, 64 MB)
- [WARNING] web/index.html - PDF reason not held by a test --> FIXED (f9781adc02)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs
**Self-generated:** not looked up (recorded BRANCH)
- [WARNING] engine/backupoffice.js - a key split by field/hyperlink/sdt markup was not joined --> FIXED (5866f117ed, INLINE)
- [WARNING] engine/backupoffice.js - generated labels blanked in every part, not only their own --> FIXED (5866f117ed)
- poll: duplicate

#### Iteration 5
**Reviewer model:** opus
**New findings:** 2 WARNINGs
**Self-generated:** not looked up (recorded BRANCH)
- [WARNING] engine/backupoffice.js - part names did not go through the scanner's name rules --> FIXED (5eb1f2ca55)
- [WARNING] engine/backupoffice.js - zip header fields with no content never validated --> FIXED (5eb1f2ca55)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs
**Self-generated:** not looked up (recorded BRANCH)
- [WARNING] engine/backupoffice.js:61 - text parts chosen by name only; .htm/.yaml parts got the weaker binary check --> FIXED (d33c517bbb)
- [WARNING] engine/backupoffice.js:261 - attribute values never seen with character references decoded --> FIXED (d33c517bbb)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 1 CONVENTION
**Self-generated:** not looked up (recorded BRANCH)
- [BLOCKER] engine/backupoffice.js:260 - UTF-16 parts and NUL-split keys passed the text path unread --> FIXED (872ac10dba)
- [WARNING] engine/backupoffice-10780.test.js:83 - helper used a stand-in binaryClean --> FIXED (872ac10dba)
- [WARNING] engine/backupoffice.js:139 - free general-purpose flag bits --> FIXED (872ac10dba)
- [WARNING] engine/attachments.js:385 - per-poll stats --> duplicate of iteration 1
- [CONVENTION] .claude/plans/officebackup-10780.md:14 - section 1 numbers stale --> FIXED (872ac10dba)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
**Duplicates of prior findings:** 4 (thread cost: rows 2/6; poll stats: row 4; "not in the backup" wording: plan's weakest premise, row 22; blanked labels and DOS time: plan residuals, row 23)
**Converged** - no new actionable findings. NIT "doc comment detached from officeScan" fixed in 010fe8fcfa.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/backupoffice.js | BRANCH | compressed part taken unread | FIXED | bd21f2ba30 |
| 2 | 1 | WARNING | engine/backupoffice.js | BRANCH | text part CPU cost | FIXED | bd21f2ba30 |
| 3 | 1 | WARNING | engine/backupoffice-10780.test.js | BRANCH | mimetype pinned string | DEFERRED | pin is the contract |
| 4 | 1 | WARNING | engine/attachments.js | BRANCH | room poll I/O | FIXED | bd21f2ba30 |
| 5 | 2 | BLOCKER | engine/backupoffice.js | BRANCH | folder entry bytes | FIXED | e84eac2196 |
| 6 | 2 | WARNING | engine/backupoffice.js | BRANCH | thread blocking | FIXED | e84eac2196 |
| 7 | 2 | WARNING | engine/backupoffice-10780.test.js | BRANCH | info:true untested | DEFERRED | killed mutant covers it |
| 8 | 3 | BLOCKER | engine/backupoffice.js | BRANCH | masking placeholder | FIXED | f9781adc02 |
| 9 | 3 | WARNING | engine/backupoffice.js | BRANCH | encrypted reason | FIXED | f9781adc02 |
| 10 | 3 | WARNING | engine/backupoffice-10780.test.js | BRANCH | budget test control | FIXED | f9781adc02 |
| 11 | 3 | WARNING | engine/backupoffice.js | BRANCH | 64 MB total cap | FIXED | f9781adc02 |
| 12 | 3 | WARNING | web/index.html | BRANCH | PDF reason test | FIXED | f9781adc02 |
| 13 | 4 | WARNING | engine/backupoffice.js | BRANCH | INLINE split keys | FIXED | 5866f117ed |
| 14 | 4 | WARNING | engine/backupoffice.js | BRANCH | labels only in own part | FIXED | 5866f117ed |
| 15 | 5 | WARNING | engine/backupoffice.js | BRANCH | part names via pathDecision | FIXED | 5eb1f2ca55 |
| 16 | 5 | WARNING | engine/backupoffice.js | BRANCH | header fields validated | FIXED | 5eb1f2ca55 |
| 17 | 6 | WARNING | engine/backupoffice.js:61 | BRANCH | text by bytes | FIXED | d33c517bbb |
| 18 | 6 | WARNING | engine/backupoffice.js:261 | BRANCH | decoded attribute view | FIXED | d33c517bbb |
| 19 | 7 | BLOCKER | engine/backupoffice.js:260 | BRANCH | UTF-16 / NUL parts | FIXED | 872ac10dba |
| 20 | 7 | WARNING | engine/backupoffice-10780.test.js:83 | BRANCH | real binaryClean in tests | FIXED | 872ac10dba |
| 21 | 7 | WARNING | engine/backupoffice.js:139 | BRANCH | flag bits | FIXED | 872ac10dba |
| 22 | 7 | CONVENTION | .claude/plans/officebackup-10780.md:14 | BRANCH | plan section 1 stale | FIXED | 872ac10dba |
| 23 | 1-8 | WARNING | engine/backupoffice.js | BRANCH | crafted-file residuals (blanked labels, DOS time, gone-wording) | DEFERRED | stated in the plan as residuals / weakest premise |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- OLE renamed .doc reads "password protected" (iteration 5), kept
- non-inline element between key halves not joined, crafted files only (iteration 6), noted in the plan
- 12 Unix permission bits unconstrained, cannot carry a key (iteration 6)
- PDF reason matched by exact source spelling in the page test (iteration 7)
- header comment said "twice" (iteration 7), fixed in 872ac10dba
- text-by-bytes parts skip binaryClean, by design (iteration 8)
- officeScan doc comment detached (iteration 8), fixed in 010fe8fcfa

### Strengths (across all iterations)
- Fail-closed zip reader: records tile the file, local headers match directory records, exact inflate size, CRC checked
- Limits checked from the directory before any inflate, and again by inflate's output cap
- Restore names left-out files only on this computer; a remote session gets counts
- Room draws a missing file as a plain card, not a link that leads nowhere
- Every rule has a test with a control, and each fix's mutant was killed
- Measured on 1,289 real office files on this Mac: 98% taken, unchanged across iterations 5 to 7
