---
pre_challenge: true
method: challenge-loop
branch: restorenotice-10523
diff_hash: ff740996a18e6fecc7e7757c20ad49ceeede33a68e05202abe595f5ccd73d80c
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T02:24:35Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3 (6.0 validation passed first, so the blind reviewers ran iterations 1 to 3)
**Converged:** Yes
**Total findings:** 5 in the ledger (0 BLOCKERs, 4 WARNINGs, 1 CONVENTION) plus 14 NITs
**Fixed:** 4 | **Deferred:** 1 | **Asked (awaiting user):** 0

The design itself was reviewed and approved by Mona Lisa (12-08 13:28 CST) before this loop.

### Per-Iteration Breakdown

#### Before iteration 1
- [CONVENTION] .claude/plans/ no plan file --> FIXED (054db4a6a2)

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:20628 the live region sat inside the hidden notice and was filled a frame after it showed, a timing bet a screen reader can lose --> FIXED (d1a656ae78): the never-hidden wrapper is the live region (the #3923 pattern)
- [WARNING] web/index.html:20632 the Start again error line sat inside the notice, so a repaint that hid the notice hid the error --> FIXED (d1a656ae78): the error line is outside the notice
- [NIT] put() rebuilt unchanged words on every repaint --> FIXED (d1a656ae78)
- [NIT] the last "this board was restored" log line --> FIXED (d1a656ae78)
- [NIT] plan commit count and Kosmos+ sentence --> FIXED (d1a656ae78)
- [NIT] the success line lands several rows from the button (design-approved layout), kept
- [NIT] inline font-size copies the section's 13px rather than taking it from a rule, kept (the browser check pins equality)
- [NIT] no assertion for the nowrap span around "sign-in", kept

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] web/index.html:41625 Start again was unhidden at once while the words came a frame later, so a screen reader could hear the button first --> FIXED (282522b991): words, button and notice are set in one paint; the browser check records the moment the notice first shows
- [NIT] plan: the readiness and status words reach agents too --> FIXED (282522b991)
- [NIT] "Start again lets them post again" repeats "again" (the design-approved wording), kept
- [NIT] two status regions in one section, kept
- [NIT] a hyphenated token with trailing punctuation stays on one line, kept

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 after deduplication (1 WARNING deferred on measurement), 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:20631 the size check "cannot pass" (head and body 13px against a 15px section) --> DEFERRED: measured in the browser 2026-12-08 20:24 CST, section 13px, head 13px, body 13px, the check passes (a rule the reviewer did not find sets the section's text to 13px)
- [NIT] the bold head inherits a tighter line height than the body, kept
- [NIT] role=status is atomic, so a change re-reads the whole notice with its button, kept
- [NIT] the first-show observer sees the end of a paint, not the order within it, kept
**Converged:** no new actionable findings.

### Browser-check controls (render-community-switch-4288)
- 282522b991 (fixed): every check passes, including both review checks and the sizes (13px, 13px, 13px)
- 054db4a6a2 (before iteration 1, same check file): fails the review 1 and review 2 checks
- d1a656ae78 (before iteration 2, same check file): fails only the review 2 check

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | pre | CONVENTION | .claude/plans | BRANCH | no plan file | FIXED | 054db4a6a2 |
| 2 | 1 | WARNING | web/index.html:20628 | BRANCH | live region inside the hidden notice | FIXED | d1a656ae78 |
| 3 | 1 | WARNING | web/index.html:20632 | BRANCH | Start again error inside the notice | FIXED | d1a656ae78 |
| 4 | 2 | WARNING | web/index.html:41625 | SELF | button unhidden before the words | FIXED | 282522b991 |
| 5 | 3 | WARNING | web/index.html:20631 | BRANCH | size check cannot pass | DEFERRED | measured, passes |

### Strengths (across all iterations)
- The paint counter, then the single paint, keep an older paint's words from overwriting a newer one (iteration 1)
- Start again's visibility comes from one value instead of a duplicated policy expression (iteration 1)
- No caller or test outside the diff expects the old sentences (iterations 1, 3)
- The OFF sentence promises nothing about what was waiting, pinned both ways by the route test (iterations 1, 2, 3)
- A policy sentence still decides first (iteration 3)
