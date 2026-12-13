---
pre_challenge: true
method: challenge-loop
branch: badgefollow-10934
diff_hash: 1d6c79fcd299d78b78dd44f87be51c3264be684e9ad5e9ace77832a6f1d3ce99
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T09:10:16Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the cap)
**Converged:** Round 8 (whole branch, Sonnet) found no BLOCKER and no wrong behaviour; its one WARNING is test
coverage of a rung that behaves correctly, deferred with its NITs to task 62 of Fleet Builders by the 8-round rule.
**Reviewers:** opus and sonnet, alternating, one at a time, blind.

### Per-Iteration Breakdown

#### Iteration 1 (opus): 0 BLOCKERs, 2 WARNINGs, 4 NITs
- [WARNING] a keyboard close on an agent's conversation still fell to the body --> FIXED (the open .dsec).
- [WARNING] a focused page drew the default ring --> FIXED then, superseded in round 6 (the page is no longer a target).
- NITs: stale tabindex, pointer-control wording --> FIXED; fractional-width arm, screen-reader naming --> later rounds.

#### Iteration 2 (sonnet): 0/0, 3 NITs
- Hover half of the complement; a focus that does not take --> FIXED. Settings dsec preference --> FIXED in round 3.

#### Iteration 3 (opus): 0/0, 5 NITs
- Round 2's hover-on-demand reason was wrong (engines report none or hover) --> comment corrected.
- Open section first; tabindex removed only if added; complement arm added. Measured: an iframe 1159.5px wide lays
  out 1160 in both engines, so no fractional width is reachable; the arm says so.

#### Iteration 4 (sonnet): 0 BLOCKERs, 2 WARNINGs, 5 NITs
- [WARNING] Chromium focuses a clicked button, so a pointer close moved the focus --> FIXED: key press only (detail 0);
  unit test and a Chromium arm, which fails without it.
- [WARNING] hover half untested --> FIXED (no-hover arm; made able to fail in round 7).

#### Iteration 5 (opus): 0 BLOCKERs, 2 WARNINGs, 4 NITs
- [WARNING] the focus-elsewhere guard untested --> FIXED (unit test; mutant fails).
- [WARNING] keyboard landing showed no ring, against #4961 --> FIXED, later simplified in round 6.
- :has() rule split; comment claims narrowed.

#### Iteration 6 (sonnet): 0 BLOCKERs, 2 WARNINGs, 5 NITs
- [WARNING] a page's borrowed ring survived a pointer press; [WARNING] a page hidden while focused could keep its
  borrowed tabindex, label and ring --> FIXED by removing the page target: the focus goes only to what the board
  already has (the open section, else focusBoardHome), so nothing is borrowed or undone.

#### Iteration 7 (opus): 0 BLOCKERs, 3 WARNINGs, 5 NITs
- [WARNING] Create landed on the Agents tab --> FIXED (step heading, else its first control: Back); arm via openCreate.
- [WARNING] the no-hover arm laid out 980 wide and could not fail on hover --> FIXED (viewport tag, asserts 1280).
- [WARNING] browser-check trailers predated the code --> FIXED: every gate-matched check rerun at 9f7b5a0441.

#### Iteration 8 (sonnet, whole branch, final): 0 BLOCKERs, 1 WARNING, 5 NITs
- [WARNING] the step-heading rung has no arm that can fail (behaviour correct) --> DEFERRED: task 62.
- NITs (heading ring, focusBoardHome scroll wording, a unit message, the media-block lookup, a comment fragment)
  --> DEFERRED: task 62.

### Validation
- web.storebadge-10934.test.js 9/9; server.test.js icons test; every mutant named above failed as it should.
- render-storebadge-10934 all passed, Chromium and WebKit, at 9f7b5a0441; the seven gate-matched checks passed there
  (render-detail-signedout-8662 through tools/browser-checks.sh, 49 checks).
