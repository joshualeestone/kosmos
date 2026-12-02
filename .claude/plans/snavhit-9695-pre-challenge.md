---
pre_challenge: true
method: challenge-loop
branch: snavhit-9695
diff_hash: f816ca56f81a82d2a65d6759a23509cfcb1d4178ea4607652efd398c800a258b
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T14:04:05Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 13 (0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 11 NITs)
**Fixed:** 2 WARNINGs and 4 NITs | **Deferred:** 0 actionable (7 NITs recorded, not acted on) | **Asked (awaiting user):** 0

Order note: the 6.0 validation helper did not run before iteration 1, because a browser-check run was queued
against this worktree and suites run only through the machine queue. Validation ran at 6j instead, through
the queue, on the final head a80c3929be: pre-pr 485 tests, 0 fail; validation-log PASSED (hash f816ca56f81a);
subdir audit rc 0. The queued browser check (KOSMOS_BC_CI_ALLOWLIST=render-snav-head-4979) also ran frozen at
a80c3929be: chromium and webkit phone arms PASS, with the new fields filled (hit "button.on < nav#s-nav.snav",
pillInStack true, vv [0,0,375,667,1]).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop commit yet)
- [NIT] docs/browser-checks/render-snav-head-4979.js:323 - `el.id` can be a named form control, not a string --> FIXED (db6a829058), guarded with typeof
- [NIT] docs/browser-checks/render-snav-head-4979.js:320 - comment said a null hit means outside the viewport; null also means nothing hit-testable --> FIXED (db6a829058), claim removed from the comment
- [NIT] .claude/plans/snavhit-9695.md - "byte for byte" overstated --> FIXED (db6a829058), reworded

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/render-snav-head-4979.js:319 - the top element alone cannot separate an overlay from an offset point --> FIXED (fb9d92f629): pillInStack and stackTop from elementsFromPoint, and vv (visual viewport); the reading guide went into the plan, not a comment
- [NIT] docs/browser-checks/render-snav-head-4979.js:322 - a third element formatter in the file; the two older ones lack the new guards --> not acted on: aligning them touches two other arms for text-only differences
- [NIT] docs/browser-checks/render-snav-head-4979.js:323 - four-name chain may cut off the covering component --> FIXED (fb9d92f629): stops at the first ancestor with an id, six names at most

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (the cited plan line predates the loop commits that made it stale)
- [WARNING] .claude/plans/snavhit-9695.md:13 - plan still said "up to three parents" after the chain changed --> FIXED (a80c3929be)
- [NIT] docs/browser-checks/render-snav-head-4979.js:326 - confirms the null-hit path is safe (no change asked)
- [NIT] .claude/plans/snavhit-9695.md:30 - give each array's order --> FIXED (a80c3929be)
- [NIT] docs/browser-checks/README.md:764 - row could mention the diagnostic --> not acted on: the row lists no result fields

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] commit b8cfe6e4e9 message says "up to three parents" --> not acted on (a code change would reopen the loop); stated in the PR body
- [NIT] .claude/plans/snavhit-9695.md:34 - chk prints the fields on green runs too, a baseline for a red --> not acted on; stated in the PR body
- [NIT] docs/browser-checks/render-snav-head-4979.js:330 - scrollX not recorded --> not acted on: vv covers the visual offset and a 375px page should not scroll sideways
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 2 | WARNING | docs/browser-checks/render-snav-head-4979.js:319 | BRANCH | top element cannot tell overlay from offset | FIXED | fb9d92f629 |
| 2 | 3 | WARNING | .claude/plans/snavhit-9695.md:13 | BRANCH | plan's hit-chain description stale | FIXED | a80c3929be |

### NITs (non-blocking, across all iterations)
- [NIT] render-snav-head-4979.js:323 - id may be a form control (iteration 1, fixed)
- [NIT] render-snav-head-4979.js:320 - null-hit comment overstated (iteration 1, fixed)
- [NIT] plan - "byte for byte" (iteration 1, fixed)
- [NIT] render-snav-head-4979.js:322 - three formatters (iteration 2)
- [NIT] render-snav-head-4979.js:323 - chain depth (iteration 2, fixed)
- [NIT] render-snav-head-4979.js:326 - null path safe (iteration 3)
- [NIT] plan:30 - array orders (iteration 3, fixed)
- [NIT] README.md:764 - row (iteration 3)
- [NIT] first commit message wording (iteration 4)
- [NIT] plan:34 - green runs print a baseline (iteration 4)
- [NIT] render-snav-head-4979.js:330 - no scrollX (iteration 4)

### Strengths (across all iterations)
- The pass condition is the same expression; every new field is added only, and nothing else in the repo reads the result (iterations 1-4)
- The diagnostic cannot throw: string guards for SVG className and form-shadowed id, a capped walk, a null-guarded visualViewport (iterations 1, 3, 4)
- The plan rejects skipping, retrying and trial-clicking the arm for the right reason (iterations 2-4)
