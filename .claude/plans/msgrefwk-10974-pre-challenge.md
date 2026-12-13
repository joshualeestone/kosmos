---
pre_challenge: true
method: challenge-loop
branch: msgrefwk-10974
diff_hash: 08c8898746033bc015eaa91cefe29eb23383417577f8f079b3a02df4b9b2b1d1
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T02:43:42Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Branch:** msgrefwk-10974 (kosmos#10974). docs/browser-checks/render-msgref-4631.js only: its real-WebKit arms (R12, C3) wait out a pending scroll event before each real right-click, then wait for the menu or the copy instead of a fixed 150 ms, read the menu again two frames later, and report the scrolls seen after the click. The selection control waits for its right-click to reach the page. No retry is added.

**Cause, measured:** WebKit delivers a scroll's event at its next frame; the page closes the menu on any scroll; paintRoom ends with scrollIntoView. Instrumented: the late scroll event arrived 9 ms before the right-click on a quiet machine. A forced race (a scroll set inside an animation-frame callback, then the click at once), 10 runs each on the final code: the old order left the menu closed in 10 of 10, the fix in 0 of 10. C3's own CI reds are not explained by paintRoom's scroll and are not measured; settle before C3 covers a pending scroll of any origin.

**Validation:** pre-PR validation through the heavy queue, PASSED (66 test files and the gates). Tree guards: 1997 pass, 0 fail. The check on the branch: 69 pass. Mutations, from a saved copy of web/index.html, restored: the WebKit menu not opening fails R12 and C3 with "scrolled":0; the WebKit menu opening over the person's own selection fails the control ({"kept":false,"arrived":true}).

#### Iteration 1 (opus, blind)
- No blocker. The cause and settle read correct. WARNINGs taken: C3's cause marked unmeasured; the menu read two frames after it shows; the control waits for its right-click. NIT taken: settle cannot hang.

#### Iteration 2 (sonnet, blind, whole branch)
- No blocker. WARNING taken: twoFrames capped. NITs taken: plan wording, settle ends once, only a timeout swallowed.

#### Iteration 3 (opus, blind, whole branch): converged
- No blocker, no warning. NIT taken: settle's comment says what it waits for. NIT kept: early-ended timers not cleared (harmless).
