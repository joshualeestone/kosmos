---
pre_challenge: true
method: challenge-loop
branch: calmreload-4347
diff_hash: cd9cd71f7df0e1b246948e92e1a11fc6a6cf40ef7a4b72b514c6d40f2a68d0d1
validation: passed (tools/pre-pr.sh 14:00 CST: 588 test files and the gates, rc 0, both browser gates with five per-check surface overrides named in the commit; new browser check render-calmreload-4347 14 of 14 on a sandboxed board, and red under two mutants (the old visible-page rule, and no quiet test); focused tests 58 of 58; mutants 7, 11 and the boundary test, all killed. Rebased onto main 13:26 CST)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-11T18:23:35Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3 blind reviews (Opus, Sonnet, Opus), one reviewer at a time.
**Converged:** Yes. Round 3 raised no BLOCKER and called the branch ready; its cheap NITs were taken.

Origin column: not looked up per finding, so every row counts as BRANCH, the fail-safe value.

#### Iteration 1 (Opus)
FIXED in 3341ee7093; details in .claude/plans/calmreload-4347.md.

#### Iteration 2 (Sonnet)
FIXED in 54cba69653.

#### Iteration 3 (Opus)
FIXED in 036c8a6c76; converged.

### Final Ledger

| Round | Finding | Outcome |
|---|---|---|
| 1 | [BLOCKER] the personal backup recovery code, shown once in Settings, lost by a visible reload; same for a backup turn-on in flight | FIXED, Settings open and eight busy flags hold |
| 1 | [WARNING] a device sign-in code dies mid sign-in | FIXED, a shown .devcode holds |
| 1 | [WARNING] scroll place lost | FIXED, a thread scrolled up holds |
| 1 | [WARNING] Undo buttons and receipts vanish | FIXED, a shown Undo holds, quiet time 2 minutes |
| 1 | [WARNING] the old "never in front" assertion was vacuous | FIXED, replaced by a pointer |
| 1 | [NIT] a missing tipMenuOpen allowed the reload | FIXED |
| 1 | [NIT] a focused empty box did not hold | FIXED |
| 1 | [NIT] dialogs checked twice | KEPT, harmless |
| 2 | [WARNING] #pj-thread never scrolls, so its hold could not fire; .asp-th missed | FIXED, holds by scrolling class, guarded to scroll and be drawn |
| 2 | [WARNING] touch scrolls and scrollbar drags are not input | KEPT, same as the Mac rule; place covered by the scroll hold |
| 2 | [WARNING] busy flags read only at poll time | KEPT, that is what lets a busy page reload at the next quiet poll |
| 2 | [NIT] header comment said 30 s | FIXED |
| 3 | [WARNING] the hold measures position, not intent | KEPT, safe direction; browser-check arm planned |
| 3 | [NIT] .asp-th is behind the dialog hold | KEPT as a backstop, comment says so |
| 3 | [NIT] duplicate 4 px slack | FIXED, threadAtBottom |
| 3 | [NIT] no test near the slack | FIXED, 3 px and 6 px cases |
