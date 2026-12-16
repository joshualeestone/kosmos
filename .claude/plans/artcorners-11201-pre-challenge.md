---
pre_challenge: true
method: challenge-loop
branch: artcorners-11201
diff_hash: 3c3992ec260c807a2fa78a48ed85a41f24a9f7ae4feb5af7e52fe17b7325020b
validation: full validation queued on Mortals for this head; its result is in the PR description
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-16T03:06:21Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6, each over the whole branch
**Converged:** Yes, rounds 4, 5 and 6 raised one NIT each
**Total findings:** 15 (0 BLOCKERs, 5 WARNINGs, 10 NITs)
**Fixed:** 5 WARNINGs, 6 NITs | **Left, reasons below:** 4 NITs

After round 4: one comment in the check changed; the branch was rebased clean on main; and one corner of Slide Maker's tile
was added to the check's named exceptions, after a red on the hosted Linux WebKit only. Round 5 reviewed that head.
After round 5: the hosted Linux WebKit stopped with an error, because one photograph of every picture at 2x was too tall for
it; the check now photographs a third at a time. Round 6 reviewed that head. Re-run on it: 451 pass; on main's page it fails.

Run before this proof: the marketplace check, 451 pass in two engines at two screen densities; with the old styles its
picture arms fail, and without the small icon's rule it fails on the 12 corners round 3 found. Page tests 4,515 pass, 0
fail (before round 2's change to the check and round 3's one style rule); tree guards pass.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 2 WARNINGs, 2 NITs
**Self-generated:** 0
- [WARNING] web/index.html - thin pale lines still showed on three teams' pages --> FIXED: larger figures
- [WARNING] render-marketplace-10403.js - the check could not see a line under 1.5 px --> FIXED: reads the last two pixels at double density, and fails at the old figures
- [NIT] the phone tile size was wrong --> FIXED
- [NIT] the picture count was a loose floor --> FIXED: exact counts

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs, 4 NITs
**Self-generated:** 0
- [WARNING] the check missed the widest sizes --> FIXED
- [WARNING] the plan and a comment overstated how narrow the exceptions are --> FIXED
- [NIT] the 88 px phone icon was not tested --> FIXED
- [NIT] the phone height is set by hand in the check, not read from the media rule --> LEFT: the rule is one line and the size is what matters here
- [NIT] hover is not checked --> LEFT: hover moves the frame with its picture
- [NIT] a file whose corner pixel is dark beside a pale wedge would be skipped --> LEFT: no such file today

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 WARNING, 1 NIT
**Self-generated:** 0
- [WARNING] WebKit at single density still drew a line on four of the small icons --> FIXED: 9% for that icon, and every size is run at both densities
- [NIT] the widest size was wrong and phone covers were not run --> FIXED

#### Iteration 4
**Reviewer model:** opus (round 3's reviewer, resumed)
**New findings:** 1 NIT
**Self-generated:** 0
- [NIT] two Family Budget exceptions also cover a faint trace of the cut corner in WebKit at 1x --> FIXED: the comment says so

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 1 NIT
**Self-generated:** 0
- Slide Maker's exception was tested from the picture file: no pale pixel survives in that corner at that size, scaled or not; the darker sample is the word "action"
- [NIT] the comment could name that word for the four Slide Maker entries --> LEFT: it already lists "a word" among the reasons

#### Iteration 6
**Reviewer model:** opus
**New findings:** 1 NIT
**Self-generated:** 0
- computed every size's height at 2x: the tallest third is 11,268 px against a limit of 32,767; each picture is still checked exactly once
- [NIT] this proof described the head before the split --> FIXED: restamped
