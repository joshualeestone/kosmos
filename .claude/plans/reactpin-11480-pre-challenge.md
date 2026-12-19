---
pre_challenge: true
method: challenge-loop
branch: reactpin-11480
diff_hash: 1b2cdb5334c8e37e0cc4098a5a9842b544e42db3d75c3fc3098fced7d0b66b3f
validation: passed
subdir_audit: passed
timestamp: 2026-12-18T20:40:39Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes
**Total actionable findings:** 1 must-fix fixed, 5 nits fixed, 1 nit accepted
**Deferred:** 0 | **Asked (awaiting user):** 0

#### Iteration 1 (opus, blind, commit fdecfb0bc5)
- [NIT] The floor pin always wrote scrollTop, which can stop a trackpad's momentum. Fixed in cb82f41c0e: written only when the floor moved away by 1 px or more.
- [NIT] The check's pill field was true before any reaction (the quick-react bar's 🔥). Fixed: it reads button.rxn[data-emoji="🔥"], and the controls assert no pill before reacting.
- [NIT] Nothing exercised a row growing ABOVE a reader back in the conversation. Fixed: a new arm with anchoring off grows the row cut off at the top; main moves the reader 30 px in both engines, the fix holds them.
- [NIT] The #11094 comment still said a floor reader was left to pinToBottom. Fixed.
- Checked: hidden box, first paint, scroll and observer ordering, earlier pages, room search, shrinking rows, no fight with pinToBottom, performance.

#### Iteration 2 (sonnet, blind, whole branch at cb82f41c0e)
- [MUST-FIX] browser-checks-reason-grep.test.js needed a SITE_COUNTS line for the new check. Fixed in 75e3f4782b ([2, 0], sorted).
- [NIT] "At the floor" is within THREAD_BOTTOM_SLACK, so a reader a few pixels up is taken down as a row grows. Intended; the comment now says so.
- [NIT] The README's room claim was stronger than the arm (paintThreadInto + repaintReactions, not paintRoom + rxnToggle). Fixed: the README names the path.
- [NIT] A box shown again after being hidden: putReaderBack may read a stale anchor before the box observer's re-read. Accepted: the scrollTop !== __markedTop guard covers it, pictures already had this shape, and no reader can scroll a hidden box.
- Checked: first reports after every repaint, no feedback loop, registration in tools/browser-checks.sh and the README; ten browser-checks meta tests pass.
- The CI-mode surface gate then named render-unread-edge-3743 (the new line reads data-mid); it runs on this branch and passes in both engines; per-check trailer on 75e3f4782b. Tree guards 6,609 pass.

#### Full validation
- On Mortals at 75e3f4782b: clean, hash 2a300b278a16fbacb11233655bcf18de3bafd6e98b7b224082401ba38c84d053.
- Browser checks run here: render-reactpin-11480 (both engines; main fails 6 arms), dm-picture-hold-11094, dm-earlier-5841, room-msgbox-2806, unread-edge-3743, dm-sendjump-4639; refusedbody-6192, stepupask-6616, stepuphere-8728, fields. contrast and calmreload-4347 fail the same arms on main's page on this Mac's empty board (agent panel needs agents; reload needs first-run state), not this change.
- After the proof: two commits add the reactpin-11480 screen to docs/browser-checks/mobile-shots.js for the design shots (react to the newest message; the route answers a count of one). The 10 test files that read mobile-shots.js pass, 122/122. Full validation rerun on Mortals at c3103029fc: clean, hash 1b2cdb5334c8.
