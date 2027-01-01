---
pre_challenge: true
method: challenge-loop
branch: latepdf-12113
diff_hash: 66816c7330da4aeadb68bb61e07d42bd46f4d9805469b5706a79eef3edc575a4
validation: passed
subdir_audit: passed
timestamp: 2027-01-01T12:30:24Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7 (5, then 2 more after the rebase onto kosmos#12108)
**Converged:** Yes
**Total findings:** 28 (0 BLOCKERs, 5 WARNINGs, 6 CONVENTIONs, 17 NITs)
**Fixed:** 11 actionable (5 WARNINGs, 6 CONVENTIONs), plus 6 NITs | **Deferred:** 0 actionable | **Asked (awaiting user):** 0

Validation (helper plus subdir audit) passed after every fix commit: 7df0e9a1ca, 9120a89ab3, 61b2456fd5 (after one
failure on the browser-check gate, fixed with a Browser-check trailer), f2f7428d75 (hash 8b594e37f039). After kosmos#12108
merged into main at 05:41 and conflicted in the late-PDF loop, the branch was squashed onto its merge base and rebased
onto main 520936d208 as 5901de2711 (both returns kept, Angel's `stopped` check first; validation passed, hash
e245e61e54e8), then 4862b1c979 (hash 66816c7330da, the hash above).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 3 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (first reviewer pass)
- [WARNING] engine/backupscan.js late-PDF loop - a late PDF followed by other bytes answered damaged, which went on, so a key in its compressed stream was stored --> FIXED (7df0e9a1ca: reader given buf.subarray(at - 1) with at 1; any skip except notPdf refuses)
- [CONVENTION] engine/backupscan.js - stale "for keys only" comment --> FIXED (7df0e9a1ca)
- [CONVENTION] engine/backuppdf.js laterHeaders doc - stale "for keys only" --> FIXED (7df0e9a1ca)
- [CONVENTION] engine/backuppdf-latepdf-11583.test.js header - stale wording --> FIXED (7df0e9a1ca)
- [NIT] plan "Not done" out of date --> fixed (7df0e9a1ca)
- [NIT] no fixture for a reader bug that throws (answers unchecked, refused)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 2 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the plan's superseded passage, left by iteration 1's edit; judged from the commit that wrote the lines, not a mechanical blame)
- [WARNING] engine/backupscan.js:553 - comment claimed notPdf whenever no object was read; xref/trailer prose after a late header answered damaged and was refused --> FIXED (9120a89ab3: notPdfSyntax(); comment rewritten; tests both sides)
- [CONVENTION] .claude/plans/latepdf-12113.md - superseded wording contradicted the code --> FIXED (9120a89ab3)
- [CONVENTION] engine/backuppdf-latepdf-11583.test.js - two test titles claimed what the tests no longer check --> FIXED (9120a89ab3)
- [NIT] one junk line between a late header and its first object answers notPdf; 16-try cap --> recorded in plan Known limits
- [NIT] containers holding a PDF with bytes after it are refused whole --> recorded in plan Known limits
- [NIT] engine/backuppdf.js:423 long comment line --> fixed (9120a89ab3)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the refusal line it cites was written by iteration 1's fix)
- [WARNING] engine/backupscan.js:560 - a notes file quoting a whole PDF object past the window is refused with "it is damaged", which reads wrong for a non-PDF file --> FIXED (61b2456fd5: WHY.lateDamaged, added to web/index.html PB_WHY_PLAIN; test pins the notes case)
- [NIT] trailer catch needs a why-comment --> fixed (61b2456fd5)
- [NIT] bare-PDF control asserted action only --> fixed (61b2456fd5)
- [NIT] expected reason chosen by label --> fixed (61b2456fd5)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 of the above (the loosening it cites was written by iteration 2's fix)
- [WARNING] engine/backuppdf.js:546 - the xref/trailer loosening also applied inside the window, where main answered damaged; a bad xref line there let a key in a later stream through --> FIXED (f2f7428d75: badTable() answers damaged unless `at` is given; test with a key inside the window, late control; red with the scoping removed)
- [NIT] no fixtures for encrypted, embedded, tooBig late PDFs

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
No new actionable findings. The branch then had to be rebased (kosmos#12108), so the loop went on over the resolution.

#### Iteration 6 (after the rebase)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 of the above (the refusal line is this branch's own)
- [WARNING] engine/backupscan.js:591 - a compressed container holding a stored late PDF (a zip) got the late-PDF reason before the compressed check and lost `verdict: 'compressed'` (no longer cached as skipped) --> FIXED (4862b1c979: any refusal but a key breaks to the compressed check; test red with the break removed, key control red with the key exception removed)
- [NIT] one junk line or a bad xref line before the first object is still a mention (plan Known limits)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/backupscan.js | BRANCH | damaged late PDF with a tail let a key through | FIXED | 7df0e9a1ca |
| 2 | 1 | CONVENTION | engine/backupscan.js | BRANCH | stale comment | FIXED | 7df0e9a1ca |
| 3 | 1 | CONVENTION | engine/backuppdf.js | BRANCH | stale laterHeaders doc | FIXED | 7df0e9a1ca |
| 4 | 1 | CONVENTION | engine/backuppdf-latepdf-11583.test.js | BRANCH | stale test header | FIXED | 7df0e9a1ca |
| 5 | 2 | WARNING | engine/backupscan.js:553 | BRANCH | xref/trailer prose refused; comment overclaimed | FIXED | 9120a89ab3 |
| 6 | 2 | CONVENTION | .claude/plans/latepdf-12113.md | SELF | superseded plan text | FIXED | 9120a89ab3 |
| 7 | 2 | CONVENTION | engine/backuppdf-latepdf-11583.test.js | BRANCH | stale test titles | FIXED | 9120a89ab3 |
| 8 | 3 | WARNING | engine/backupscan.js:560 | SELF | "it is damaged" on a non-PDF file | FIXED | 61b2456fd5 |
| 9 | 4 | WARNING | engine/backuppdf.js:546 | SELF | loosening reached the in-window read | FIXED | f2f7428d75 |
| 10 | 6 | WARNING | engine/backupscan.js:591 | SELF | zip with a stored late PDF lost its compressed verdict | FIXED | 4862b1c979 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations, not fixed)
- No fixture for a reader bug that throws (iteration 1)
- One junk line, or past the window a bad xref or trailer line, before the first object makes a late PDF a mention; 16-try cap (iteration 2; plan Known limits)
- Containers holding a PDF with bytes after it are refused whole (iteration 2; plan Known limits)
- No fixtures for encrypted, embedded, tooBig late PDFs (iterations 4 and 5)
- A prose line starting with "N G obj" past the window is refused (lateDamaged); the plan says "whole object", one header line is enough. Kept as fail-closed (iteration 5)
- badTable reads the scan parameter `at`, shadowed inside the loop by a local `at`; correct by scope, a rename would remove the trap (iteration 5)
- The cut-late-PDF test asserts action only, not the reason (iteration 5)
- On a zip, the break stops at the first late PDF refused for another reason; a key in a later stored PDF is then said as compressed (skipped either way, as on main); the test comment promises slightly more (iteration 7)
- Plan says "squashed to one commit"; the iteration 6 fix is a second commit (iteration 7)
- Uncompressed containers (tar, SQLite with a PDF blob, disk image) holding a PDF with bytes after it are now left out whole; say so in the PR (iteration 7; done in the PR body)
- Commit 5901de2711: no blank line between the Browser-check and Co-Authored-By trailers (iteration 7)

### Strengths (across all iterations)
- Only notPdf goes on as other bytes, so any future reader refusal refuses by default.
- Passing the reader one byte before the header reuses the existing mention rule and keeps the long-prefix protection; at - 1 cannot go negative.
- Tests assert the reader's own answer before each scanFile verdict, with byte-0, no-tail and inside-the-window controls; each fix was shown red with its line removed.
- lateDamaged is added to both reason lists in one change, and the #10780 equality test covers the pair.
