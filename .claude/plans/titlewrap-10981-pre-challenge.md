---
pre_challenge: true
method: challenge-loop
branch: titlewrap-10981
diff_hash: bbd4f8dfa92fb8acf5cb645efff8aeef8a7a315703f981e74998aa3ac2995fce
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T05:09:32Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes. Round 6 (whole branch, Opus, after round 5 on Sonnet) found no BLOCKER and no WARNING.
**Total findings:** 0 BLOCKERs, 1 WARNING and 13 NITs across rounds 1 to 4
**Fixed:** the WARNING and 6 NITs | **Deferred to the card:** the rest (below)

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 2 NITs
- Two .pjtitle h2 rules --> FIXED (one rule). W1 did not assert the title wrapped --> FIXED.

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 4 NITs
- W1's lines > 1 holds on main too (the word drops to line 2 at the space) --> FIXED: lines >= 3.
- W3's "breaks inside a word only when it must" is untested --> FIXED: claim dropped.
- The check's engine and layout unstated --> FIXED in its header.
- The task heading's tight line spacing (predates the branch) --> DEFERRED to the card.

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs
- [WARNING] W2 at 1400 passed whether or not the name was cut --> FIXED: requires the content wider than its box
  (263 px measured); a mutant without the nowrap/ellipsis rule fails W2 at 1400.
- The CSS comment said the project name keeps its rule without saying the selector matches it --> FIXED.
- W2 assumes the default look; old Safari lacks anywhere (used widely in the page already) --> KEPT, noted.

#### Iteration 4 (whole branch)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 4 NITs
- The CSS comment does not name the Documents heading; "only at spaces" overstates for a word wider than a line;
  W2 guards a future change rather than this diff; one layout only --> DEFERRED to the card (comment wording and
  coverage; no behaviour).

#### Linux CI red at e7d1420a29
- W3 ("an ordinary title keeps one line") failed at 390: Linux's wider font wraps "Send the report" at its space,
  which the fix does not touch. W3 now uses an ordinary title that wraps at 390 and measures where each character
  lands: every line break must fall at a space. A word-break: break-all mutant fails it (3 of 3 breaks mid-word).

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 4 NITs
- [WARNING] a break at a space with no box of its own would go uncounted and fail a correct page --> FIXED: each
  character is compared with the last one that had a box; the mutant still fails W3.
- NITs (1400 arm cannot wrap, line-height "normal", "wrapped" vs clamped, min-content reach) --> header note added;
  the rest KEPT or DEFERRED to the card.

#### Iteration 6 (whole branch)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 3 NITs
- W3's mutant run --> already done (above). Two comment wordings --> DEFERRED to the card.

### Validation
- render-titlewrap-10981: all checks passed; W1 fails against origin/main's web/index.html (both widths).
- CI at 4a23ac2357: browser-checks on Linux green with the rewritten W3.
- Surface-matched checks run on this branch: render-title-descender-3438, render-titletrunc-9608,
  render-msgref-4631, render-head-row: all passed.
- tools.browser-checks-firstrun-9519 and tools.browser-checks-wired: pass. web.* tests: 4412 pass.
