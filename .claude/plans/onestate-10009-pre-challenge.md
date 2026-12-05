---
pre_challenge: true
method: challenge-loop
branch: onestate-10009
diff_hash: e1be9acd628aaa08d74a833b53982a789663875b4555a29ec83bfe4468535917
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo type-check step; validated instead by the page, engine projects and policy test files with the no-schtasks preload, the gated browser check through a Playwright stand-in driving headless Edge, and both browser-check gates, listed below)
subdir_audit: passed
timestamp: 2026-12-05T12:11:22Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (a fresh blind reviewer each round), stopped at the fleet's 8-round cap.
**Converged:** No. Round 8 found no BLOCKER; its first WARNING (presence ignoring the freshness rule) is fixed with a test; its second WARNING (a slow board poll can make a row alternate) and the repaint NIT are carded as #10059. The iPhone's wording for the new reason is #10057.

#### Iteration 1
- [BLOCKER] an untied window got a confident member row, could be red and listed as needing the person. FIXED: flagged, never red, out of the notice.
- [WARNING] project-only flags from the projects poll beside a board-poll state could contradict. FIXED: trusted only in step.
- [WARNING] stopped and trust-stuck members read "cannot see". FIXED. [WARNING] the repaint call unguarded. FIXED. [WARNING] the check did not drive the poll path. FIXED.

#### Iteration 2
- [BLOCKER] a stalled delivery turned a row red that the engine could not quiet or dismiss. FIXED in the engine: members carry deliveryStall (tie-gated).
- [WARNING] calmed rows still showed a red dot in the new look; red fields outside the one state; no positive controls. FIXED.

#### Iteration 3
- [WARNING] a model switch worded differently; untied rows coloured in the column; a calm row certified as the same; a stall worded generically. FIXED (modelName; neutral column; named calm rows only; 'delivery_stall' reason).

#### Iteration 4
- [BLOCKER] a stopped agent (board poll only) was calmed for good while red on its page; the fixture hid it. FIXED: its card's read stands; realistic fixtures (pip, lou).
- [WARNING] two presence rules; stopped members lost #3212's mark; the repaint scope. FIXED (memberPresent; the "?" kept; Settings list repainted).

#### Iteration 5
- [BLOCKER] the engine's #6341 quiet wiped for an off-roster member (red and undismissable on a paused project). FIXED: kept; the engine quiets it in a silent room.
- [WARNING] stateHeld borrowed raw (#7916). FIXED. [WARNING] no node test of the overlay. FIXED (web.onestate-10009.test.js on real cards and rows).

#### Iteration 6
- [WARNING] a stopped member lost its screen-reader sentence, and a dot covered its "?". FIXED.
- [WARNING] out of step muted the card's own red; a failing board poll kept an old reading. FIXED (engine quiet kept; 15 s freshness rule).

#### Iteration 7
- [BLOCKER] an out-of-step member reached the notice with false words ("about another project") and a Dismiss key that did nothing. FIXED: in step judged by the counted reason; otherwise pjPending, and the notice waits one projects poll.
- [WARNING] the iPhone has no words for delivery_stall. CARDED #10057.

#### Iteration 8
- [WARNING] presence ignored the freshness rule. FIXED, with a test.
- [WARNING] a board poll answering more than ~15 s late can make a row alternate. CARDED #10059.
- [NIT] two comments out of date. FIXED. [NIT] the board-poll repaint doubles the page's repaint rate and its guards are untested. CARDED #10059.

## Validation (this box, rebased on main)
- 982/982 of the page, engine projects, fixture-discipline, engine.reachable and no-name-refs suites (6 skipped).
- docs/browser-checks/render-onestate-10009.js: ALL PASS; main's page has 10 of 14 agents apart.
- Both browser-check gates (#1720, #2518) pass locally, with three per-check surface trailers.
