---
pre_challenge: true
method: challenge-loop
branch: helpbubble-11315
diff_hash: 56b3cb1b57db01f631033c6667ce71f8332d25bd84f82301e5750a722bdd8ef8
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T06:26:26Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes. Rounds 2 and 3 raised no BLOCKER; round 3's one missing check was added and fails without the line it guards.
**Fixed / accepted:** every fix has a B33 check. Left on purpose, with reasons in the plan: a focus ring lost to a wheel in a narrow window; the width decides, not the device; only a waiting reply brings the bubble back by itself.

### Validation

The full suite passed on this Mac at 1c08a13c3 (00:26 CST 12-17), diff hash 56b3cb1b57db. render-assistant-bubble-3034.js and render-assistant-hosted-3660.js pass.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet, blind.
- [WARNING] the bubble stayed away after the chat was opened and closed, and lost the keyboard with it --> FIXED
- [WARNING] the page's own scrolls hid it --> FIXED: only a finger or a wheel sends it away
- [WARNING] the X could stay without the bubble --> FIXED

#### Iteration 2
**Reviewer model:** opus, blind. No BLOCKER.
- [WARNING] switched on far down a page it did not show --> FIXED
- [WARNING] springing back from the end of the page brought it back over the list --> FIXED
- [WARNING] on a computer a scroll moved it without its "Need help?" --> FIXED
- [NIT] TalkBack's two-finger scroll may count as a finger --> LEFT: untested; one scroll up brings the button back

#### Iteration 3
**Reviewer model:** sonnet, blind, on this half alone. No BLOCKER.
- [WARNING] no check held the bubble being switched off while it is away --> FIXED
