---
pre_challenge: true
method: challenge-loop
branch: calmreload-4347
diff_hash: dc32afe0697dcda3846aacfe768bf3ccb96a0d2b0771b7661772b881d036afbf
validation: passed (focused: web.calmreload-4347 9 tests, web.reload-toast, web.noise2-6533, web.manualtoast-7938, 58 of 58; mutants 7 + 11 + review-3 boundary, all killed. tools/pre-pr.sh and a browser check of the scroll place run in the heavy slot after 13:30 and are recorded here before the PR)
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
