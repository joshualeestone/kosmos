---
pre_challenge: true
method: challenge-loop
branch: phonesign-11654
diff_hash: 04878b3c5dfea97474bf11dea514b71365ac8281a088209c803f0e62ace6d114
validation: passed
subdir_audit: passed
timestamp: 2026-12-23T01:03:10Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes (iteration 8 found no BLOCKER, WARNING or CONVENTION)
**Total findings:** 39 (1 BLOCKER, 7 WARNINGs, 0 CONVENTIONs, 31 NITs)
**Fixed:** 8 | **Deferred:** 0 | **Asked (awaiting user):** 0

The branch is stacked on PR #11653 (presenting-11643). Reviewers reviewed this branch's own change
(`origin/presenting-11643...HEAD`); the diff hash above is over `origin/main...HEAD`, as the gate computes it.

After iteration 3 converged, the design review (Mona Lisa, on PR #11661) changed the sign from `role="img"` with an
aria-label to plain text with a visually hidden " is on" (a40598dfc). That commit came after the proof, so the loop
re-opened for iterations 4 and 5.

On 12-22 the branch was rebased onto main (PR #11653 had merged), which moved the diff hash with no code
change (the two commits after the proof, 34d3b062f9 and 3c61a23707, change no file). The merge pool refused the
old hash, so the loop re-opened on the rebased branch for iterations 6 to 8, now reviewing `origin/main...HEAD`.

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
- [NIT] role="img" is read as "image" (a design choice for Mona; Mona then chose plain text, a40598dfc)

#### Iteration 4 (after the design change a40598dfc)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (the cited CSS line predates this loop's fix commits)
- [WARNING] web/index.html sign rule - the look is copied from the mark by hand and nothing fails if they drift --> FIXED (7639155d): the check compares the sign's computed red, ink, type, padding and radius with the mark's; changing only the sign's red fails it in both engines
- [NIT] 8px right margin (as iteration 3); [NIT] no live announcement (accepted); [NIT] no click for "cannot be pressed" (as iteration 3); [NIT] sideways arm Chromium only (stated in the file)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] render-presenting-11643.js LOOK list omits fontFamily and border width
- [NIT] web/index.html - VoiceOver on iPhone may read the .vh " is on" as a second item (unmeasured here; told to Mona)
- [NIT] 8px right margin; [NIT] no click for "cannot be pressed" (both as iteration 3)

#### Iteration 6 (rebased onto main)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/README.md:698 - the check's README row said nothing about the sign, unlike its header --> FIXED (628c1f6473)
- [NIT] web/index.html:1853 - the comment points at .presenting-mark, the look is in .presenting-sign (comment only; left, a web/ change needs a fresh check run)
- [NIT] web/index.html:4483 - the sign sits 8px from the screen edge on the phone; a looks call for the shots
- [NIT] .claude/plans/phonesign-11654.md:3 - "stacks on #11653" is stale --> FIXED (628c1f6473)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the README row from iteration 6)
- [WARNING] README row and check header - "shown sideways too" names no engine, and the sideways arm runs in Chromium only --> FIXED (a506ee5d9b; the claim now says Chromium only; the check re-run on this branch: all passed)
- [NIT] web/index.html:4482 - the LOOK list leaves out fontFamily, border and margin
- [NIT] web/index.html:14560 - no live announcement when the sign appears (known in the plan)
- [NIT] render-presenting-11643.js - "cannot be pressed" is shown by tag, role and tabIndex, not a click

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [NIT] render-presenting-11643.js:294 - the loop comment names one control; there are three
- [NIT] render-presenting-11643.js:298-331 - the new pages add no pageerror listener
- [NIT] render-presenting-11643.js:340-343 - the sideways arm checks only the while-on state
- [NIT] web/index.html:4482-4483 - the 8px right margin against the bar's 16px padding (a looks call)
**Converged** - no new actionable findings.

Validation after each of iterations 6 and 7 and on the final head: 4,950 then 4,985 tests, 0 failures, subdir audit clean.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | web/index.html sign rule | BRANCH | shown on any Kosmos+ remote, both pills on a computer | FIXED | d7ed87c5 |
| 2 | 1 | WARNING | render-presenting-11643.js control | BRANCH | control could not catch #1 | FIXED | d7ed87c5 |
| 3 | 1 | WARNING | web/index.html comment, plan | BRANCH | claimed phone for any remote | FIXED | d7ed87c5 |
| 4 | 2 | WARNING | render-presenting-11643.js | BRANCH | no narrow no-touch control | FIXED | 68755faf |
| 5 | 2 | WARNING | render-presenting-11643.js | BRANCH | sideways phone unguarded | FIXED | 68755faf |
| 6 | 4 | WARNING | web/index.html sign rule | BRANCH | look copied by hand, drift unguarded | FIXED | 7639155d |
| 7 | 6 | WARNING | docs/browser-checks/README.md:698 | BRANCH | README row silent on the sign | FIXED | 628c1f64 |
| 8 | 7 | WARNING | README row, check header | SELF | sideways claim names no engine (Chromium only) | FIXED | a506ee5d |

Origin is recorded BRANCH throughout: the blame lookup was not run, which is the fail-safe value.

### Checks
- render-presenting-11643.js: all passed, Chromium and WebKit, 15 arms for the sign; mutations (show rule removed; show rule outside the media block; .vh dropped; the sign's red alone changed) each fail the arm that guards them.
- web.app-header-6846.test.js and web.presenting-11643.test.js: 19 of 19.
- Screenshots at 390, light and dark, on and off.
- Validation on 68755faf and a40598df: VAL_RC=0, AUDIT_RC=0. Final validation on 7639155d: VAL_RC=0, AUDIT_RC=0.

### Strengths (across all iterations)
- CSS only, driven by body.presenting: no change to presentingSet or the masking; the early restore on reload shows it (iterations 1, 2, 3).
- The sign and the mark can only swap places: both rules sit in the one phone media block (iteration 3).
- A span with no tabindex or listener; hidden from screen readers while off (iterations 2, 3).
- Every arm can fail on its own, with controls that separate "remote" from "phone remote" (iterations 2, 3).
