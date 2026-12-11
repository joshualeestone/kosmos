---
pre_challenge: true
method: challenge-loop
branch: restartcalm-10843
diff_hash: c2906cd9697b0f6905d853a2ecfc85d7e156eea03f81d0478e06e00b56d4d654
validation: focused (the restart line, release notes and pool tests, all 145 guard files, the line's browser check 49 of 49, and the two checks its changed tokens name; the whole suite runs in CI)
subdir_audit: passed
timestamp: 2026-12-11T18:07:20Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes

#### Iteration 1 (opus, blind)
- [WARNING] the main button was worked out only when the line was drawn, up to a minute old --> FIXED, drawn at every board poll
- [WARNING] an idle card that is not reporting, stuck or holding unsent words counted as free --> FIXED, only what its own pill calls free
- [WARNING] a note no release has stamped is filed under each later build, so Not now came undone --> FIXED, the titles are kept too
- [WARNING] "they keep working" is not true of every agent --> FIXED, the words are gone
- [NIT] a refusal message could vanish on a repaint; the list's label and the checks' README had the old words --> FIXED

#### Iteration 2 (opus, blind, whole branch)
- [WARNING] drawn before the board's clock moved, a fresh working reading was set aside as old and read as free --> FIXED, drawn after it, and a set-aside working reading is never free
- [NIT] the plan overclaimed for a Not now from an older Kosmos --> FIXED

#### Iteration 3 (sonnet, blind, whole branch)
No blocker, no live failure found.
- [WARNING] the new call in the board poll had no try --> FIXED
- [WARNING] no test held the refusal message over a repaint --> FIXED, a test and a browser assertion
- [NIT] a title ending in a full stop got two --> FIXED
- [NIT] words typed a moment ago do not show as unsent yet --> known: it only decides which button is highlighted

**Converged** - no new actionable findings after these.
