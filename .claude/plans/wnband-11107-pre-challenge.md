---
pre_challenge: true
method: challenge-loop
branch: wnband-11107
diff_hash: 941d49df1247adcd972a2fef73f1e79f006babe77083fe7ea1b412294cec747b
validation: passed
subdir_audit: passed
timestamp: 2026-12-14T21:27:35Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 6 (1 BLOCKER, 5 WARNINGs, 0 CONVENTIONs, 13 NITs)
**Fixed:** 6 | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation: the repo's pre-PR run (test:pre-pr, kosmos#9486 scope; CI runs the whole suite), 4924 tests, 0 failed, hash 941d49df1247. Tree guards (146 root guard files) passed before review. render-reload-toast passed through the queue at bcc972de4.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] docs/browser-checks/render-reload-toast.js:187,217-227 - the band breaks this ungated check: link within 48 px of the box bottom, and Tab X, link, X --> FIXED (bcc972de4: link measured above the band, Tab goes on to the band's badge, Shift+Tab lands on it)
- [WARNING] web/index.html:1605 - the band's words on a new tint, contrast unmeasured --> FIXED (bcc972de4: band title and line join render-reload-toast's 4.5:1 list; passed in the queued run)
- [NIT] render-whatsnew-iphone-band-11107.js - no forced-Light arm --> taken (64080f72f)
- [NIT] web.whatsnew-iphone-band-11107.test.js - test title overstated --> taken (64080f72f)
- [NIT] plan - the pool could refuse a pending App Store item (raised again as a WARNING in iteration 2)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] docs/browser-checks/mobile-shots.js:1637 - the 10681 screen's waits are satisfied by the band's badge --> FIXED (8c95904f4: scoped to #wn-tiles)
- [WARNING] web/index.html:54672 - a pending App Store pool item would show the badge twice --> FIXED (8c95904f4: a test fails if the pool gains one; control red)
- [NIT] web.whatsnew-iphone-band-11107.test.js:43 - four-closer regex overstated --> removed (8c95904f4)
- [NIT] README - the 135 px second badge is a stand-in --> said so (8c95904f4)
- [NIT] web/index.html:1602 - band contrast measured in Chromium only (accepted)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 0
- [WARNING] web/index.html:54674 - the guard read only the pool; a hand-edited built file gets past it --> FIXED (7572478e0: the test reads web/whats-new.json too; control red). The engine and pool tool still accept the badge (#10681's own tests); retiring it is recorded in the plan as out of scope.
- [WARNING] docs/browser-checks/mobile-shots.js:1637 - the 10681 design shot now shows two badges --> FIXED (7572478e0: its comment says so)
- [NIT] tripwire test title; [NIT] Tab test title; [NIT] the stand-in badge was a focusable-looking link; [NIT] band radius 21px untied --> all taken (7572478e0)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] web/index.html:54672 - a hand-built box with the item badge still shows two links (known, disclosed, guarded for committed files)
- [NIT] tripwire test is low value (accepted; the browser check carries the behaviour)
- [NIT] render-reload-toast color-mix parsing (its rgb() reads color(srgb ...), and the queued run passed)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | docs/browser-checks/render-reload-toast.js:187 | BRANCH | link position and Tab cycle broken by the band | FIXED | bcc972de4 |
| 2 | 1 | WARNING | web/index.html:1605 | BRANCH | band text contrast unmeasured | FIXED | bcc972de4 |
| 3 | 2 | WARNING | docs/browser-checks/mobile-shots.js:1637 | BRANCH | 10681 screen waits match the band's badge | FIXED | 8c95904f4 |
| 4 | 2 | WARNING | web/index.html:54672 | BRANCH | pending App Store pool item shows the badge twice | FIXED | 8c95904f4 |
| 5 | 3 | WARNING | web/index.html:54674 | BRANCH | guard missed the built file | FIXED | 7572478e0 |
| 6 | 3 | WARNING | docs/browser-checks/mobile-shots.js:1637 | BRANCH | 10681 shot shows two badges unexplained | FIXED | 7572478e0 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- Pool tool could refuse a pending App Store item (iteration 1; covered by the repo-state test, the tool's rule left for #10681)
- Band contrast measured in Chromium only (iteration 2)
- A hand-built box (not committed) can still show two badges (iteration 4)
- The tripwire unit test is low value beside the browser check (iterations 1, 3, 4)

### Strengths (across all iterations)
- The band is in WN_HTML, so no release file can leave it out; the unit test's control cuts it out and finds none
- Padding as --wn-px/--wn-pb keeps the shared invite-step window's padding unchanged and moves the band with the narrow window
- One document-order querySelectorAll for the Tab list; a future Google Play badge joins it with no change
- Every check that reads the window's badge or Tab cycle was found and retargeted (10681, reload-toast, mobile-shots)
