---
pre_challenge: true
method: challenge-loop
branch: phonesign-11654
diff_hash: d534aa318340c385a7cbe938579d36ab1deb7097e7a4cc59fed543ba8918c91e
validation: passed
subdir_audit: passed
timestamp: 2026-12-21T23:13:50Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes (iteration 3 found no BLOCKER, WARNING or CONVENTION)
**Total findings:** 17 (1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 12 NITs)
**Fixed:** 5 | **Deferred:** 0 | **Asked (awaiting user):** 0

The branch is stacked on PR #11653 (presenting-11643). Reviewers reviewed this branch's own change
(`origin/presenting-11643...HEAD`); the diff hash above is over `origin/main...HEAD`, as the gate computes it.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above (no loop fix commit existed yet)
- [BLOCKER] web/index.html sign show rule - sat outside the phone media block while the mark's hide rule sits inside it; html.kremote alone is any Kosmos+ remote, so a remote in a computer's browser showed both pills (measured at kremote 1280) --> FIXED (d7ed87c5): the show rule moved into the media block beside the mark's hide rule
- [WARNING] docs/browser-checks/render-presenting-11643.js control - dropped kremote and width together, so it could not catch the BLOCKER; the mark was never checked at the same moment --> FIXED (d7ed87c5): Kosmos+ remote at 1280 control (mark kept, no sign), and the phone arm asserts the mark is hidden; putting the rule back outside the block fails the new control in both engines
- [WARNING] web/index.html sign comment and plan - claimed "the phone remote" for a rule that matched any remote --> FIXED (d7ed87c5)
- [NIT] role="img" vs a plain span (kept: the fuller name is wanted)
- [NIT] the sign copies the mark's look by hand rather than sharing a rule (kept: a shared rule would touch the mark's lines, which Kitty's stacked follow-ups also edit)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** not measured (the blame lookup was not run)
- [WARNING] docs/browser-checks/render-presenting-11643.js - no control for a narrow Kosmos+ remote window with no touch --> FIXED (68755faf): keeps the mark, no sign, both engines
- [WARNING] docs/browser-checks/render-presenting-11643.js - the media block's sideways-phone half unguarded --> FIXED (68755faf): 844x390 touch arm (Chromium) shows the sign, not the mark
- [NIT] shared look with the mark (as iteration 1)
- [NIT] the header grows about 36px while Presenting is on (accepted: the row exists only while on; empty on a quiet board)
- [NIT] no live announcement when the sign appears (accepted for a state sign)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] web/index.html - the sign keeps the mark's 8px right margin, so it ends 8px inside the content edge on the phone
- [NIT] render-presenting-11643.js - "cannot be pressed" is shown by tag, role and tabIndex, not by a click
- [NIT] render-presenting-11643.js header comment names two controls, not the narrow and sideways arms
- [NIT] role="img" is read as "image" (a design choice for Mona)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | web/index.html sign rule | BRANCH | shown on any Kosmos+ remote, both pills on a computer | FIXED | d7ed87c5 |
| 2 | 1 | WARNING | render-presenting-11643.js control | BRANCH | control could not catch #1 | FIXED | d7ed87c5 |
| 3 | 1 | WARNING | web/index.html comment, plan | BRANCH | claimed phone for any remote | FIXED | d7ed87c5 |
| 4 | 2 | WARNING | render-presenting-11643.js | BRANCH | no narrow no-touch control | FIXED | 68755faf |
| 5 | 2 | WARNING | render-presenting-11643.js | BRANCH | sideways phone unguarded | FIXED | 68755faf |

Origin is recorded BRANCH throughout: the blame lookup was not run, which is the fail-safe value.

### Checks
- render-presenting-11643.js: all passed, Chromium and WebKit, 13 arms for the sign; mutations (show rule removed; show rule outside the media block) each fail the arm that guards them.
- web.app-header-6846.test.js and web.presenting-11643.test.js: 19 of 19.
- Screenshots at 390, light and dark, on and off.
- Final validation on 68755faf: VAL_RC=0, AUDIT_RC=0.

### Strengths (across all iterations)
- CSS only, driven by body.presenting: no change to presentingSet or the masking; the early restore on reload shows it (iterations 1, 2, 3).
- The sign and the mark can only swap places: both rules sit in the one phone media block (iteration 3).
- A span with no tabindex or listener; hidden from screen readers while off (iterations 2, 3).
- Every arm can fail on its own, with controls that separate "remote" from "phone remote" (iterations 2, 3).
