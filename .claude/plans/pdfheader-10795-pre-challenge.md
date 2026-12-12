---
pre_challenge: true
method: challenge-loop
branch: pdfheader-10795
diff_hash: 05a6dc0870172d1f8418592b0b94d30edfb1f273bfe0cffe4303cc4eee0d5a5d
validation: passed (tools/pre-pr.sh 15:46 CST: 613 test files and the gates, rc 0; focused: 1542 tests across 74 backup, scan, export, restore, masker and attachment files, 1532 pass, 10 skipped, 0 fail, plus engine.reachable; 610 real PDFs unchanged (481 taken, 108 secret, 7 fontText, 7 tooBig, 4 damaged, 2 embedded, 1 encrypted); the later-header sweep over 3,415,979 files found 2 source files, both stored; mutants 6 then 4, all killed. Stacked on pdfbackup-10780 (#10840) at f28b54c3cd, rebased onto main after #10829 merged; this branch rebased onto it with no line of its own changed)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-12T00:10:32Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2 blind reviews (Opus, then Sonnet), one reviewer at a time.
**Converged:** Yes. Round 2 raised no BLOCKER and no MAJOR.

Origin column: not looked up per finding, so every row counts as BRANCH, the fail-safe value.

#### Iteration 1 (Opus)
FIXED in the round 1 commit; details in .claude/plans/pdfheader-10795.md.

#### Iteration 2 (Sonnet)
No BLOCKER or MAJOR; MINORs recorded under "Known limits and costs" in the plan.

### Final Ledger

| Round | Finding | Outcome |
|---|---|---|
| 1 | [BLOCKER] the wider compressed test made the export copy notes that mention a header unmasked | FIXED, compressed test at byte 0 again |
| 1 | [BLOCKER] the fallback on "damaged" stored a MacBinary PDF with a resource fork and a key not deflated | FIXED, fall back only on "not a PDF" (no object read) |
| 1 | [MINOR] the prefix read before the walk | FIXED, read after |
| 1 | [MINOR] a PDF whose page text mentions a header was refused | FIXED, the byte-0 test |
| 1 | [MINOR] the export test checked source, not behaviour | FIXED, isPdfBytes exported and tested |
| 2 | [MINOR] a PJL end-of-job trailer makes a clean printer PDF damaged | KEPT, safe direction, in the plan |
| 2 | [MINOR] a long random token in a mail prefix refuses the file | KEPT, safe direction, as the base |
| 2 | [MINOR] notes quoting PDF syntax lines after a header mention are refused | KEPT, safe direction |
| 2 | [NIT] pdfHeaderAt called twice | KEPT, it reads 1,032 bytes |
