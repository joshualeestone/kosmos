---
pre_challenge: true
method: challenge-loop
branch: navbase-9741
diff_hash: 6fd6ba5d2a708762671cd5097fea89ab2fc30b569af70df6a2395e92a2941bc6
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T23:52:10Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes - iteration 3 raised no BLOCKER, WARNING or CONVENTION
**Total findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 8 NITs
**Fixed:** 3 WARNINGs and 3 NITs | **Deferred:** 5 NITs | **Asked (awaiting user):** 0

Validation ran through the machine queue on the final head 0a1ddd9ee2: pre-pr 4386 tests, PASSED (537 test files and
the gates); validation-log PASSED (hash 6fd6ba5d2a70); subdir audit rc 0. A sweep of the 25 test files that name
navbadge, mobile-shots or the check, plus every browser-checks guard test, ran 222/222 green from the repo root. The
browser-check surface gate (function form) returned 0. Without the CSS fix the check reds 36 arms (24 header row,
12 menu column); removing the menu click reds the layout arm.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
- [WARNING] docs/browser-checks/render-nav-badges-3216.js - the 700px arm could pass on a closed menu (zero-size boxes agree with zeros) --> FIXED: an arm asserts the expected layout and that every label has height; removing the click reds it (4 arms)
- [NIT] render-nav-badges-3216.js - badge 0 is hidden, so it re-measures the control --> FIXED: said so in the arm's comment
- [NIT] web/index.html - the fix's comment trailed the closing brace --> FIXED: moved inside the rule
- [STRENGTH] minimal symmetric fix; same-page no-badge control

#### Iteration 2
**Reviewer model:** opus (default)
- [WARNING] render-nav-badges-3216.js - the menu-column arms could not fail: there the bug grows the badged tab (42.9 vs 40px) without moving its label --> FIXED: every arm holds each tab's height to its no-badge height; without the fix 12 column arms red
- [WARNING] docs/browser-checks/mobile-shots.js - the shot helper did not assert it arrived (menu open, badge drawn) and the app has no top nav --> FIXED: waits for aria-expanded and a visible badge, or fails the shot; screens marked notInApp
- [NIT] both badges at once was not measured --> FIXED: a 'both' case (Agents 9, Projects 99+)
- [NIT] plan overstated coverage --> FIXED: plan now says where each arm can red
- [NIT] badge 0 re-measures the control --> DEFERRED: kept as the hidden-at-zero contract, documented
- [STRENGTH] fix holds at text scales 0.85 to 1.5 (measured by the reviewer)

#### Iteration 3
**Reviewer model:** sonnet
- [NIT] mobile-shots.js - "the menu open" applies only at phone widths --> DEFERRED: wording only
- [NIT] plan's 36-arm figure not re-run by the reviewer --> DEFERRED: measured by the author (above)
- [NIT] the 700px arm couples to the 900px breakpoint --> DEFERRED: it fails loudly if the breakpoint moves
- [STRENGTH] no other rule overrides .navbadge's box; hit area and focus outline unchanged

### Final Ledger

| # | Finding | Status |
|---|---|---|
| 1 | 700px arm vacuous on a closed menu | FIXED |
| 2 | menu column arms blind to tab growth | FIXED |
| 3 | shot helper did not assert arrival | FIXED |

### Outstanding questions (ASKED, still unresolved when the run ended)

None.

### NITs (non-blocking, across all iterations)

8 raised, 3 fixed, 5 deferred as listed.

### Strengths (across all iterations)

Minimal one-declaration fix; measured against a same-page control; every new arm shown to red.
