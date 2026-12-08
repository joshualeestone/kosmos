---
pre_challenge: true
method: challenge-loop
branch: onestate-10009
diff_hash: 2638328cf2f1ecb0a00d15bce3363f4254b50645b45758e0f2fe3a69d9426544
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo type-check step; validated instead, after the rebase, by engine/projects-stall-10009.test.js 7/7, web.onestate-10009.test.js 14/14, web.project-needs-you-5688 13/13, web.project-notice-3923 16/16, web.samewait-8215 15/15, web.heldcount-7916 4/4, web.project-question-6483 9/9, web.pill-remembered-3958 11/11, web.tasks-look-3559 16/16, engine/projects.test.js 164 pass / 5 skipped, engine/projects-needsquiet-6341 21 pass / 1 skipped, engine/kosmosrefused-10454 23/23, engine/tasks-waitingon-6157 6/6, both browser-check gates rc 0 locally; server.todayreason-7030 fails 7 of 10 on plain main on this box too; server.test.js hung on this box and is left to CI, where it is in the Windows selection)
subdir_audit: passed
timestamp: 2026-12-08T18:06:21Z
iterations: 13
converged: false
---

## Rebased onto main 2026-12-08 (rounds 9-13)

The 13 reviewed commits were applied to current main as one commit (2,067 commits behind; six conflicts, all main's
kos_refused (#10454) beside delivery_stall, both kept). Against the reviewed diff, one content line changed:
NEEDS_REASONS lists kos_refused before delivery_stall. Five more blind rounds ran on the rebased branch:

- Round 9 (rebase 1): WARNING memberInStep had no kos_refused arm -> FIXED (test over every reason, control); WARNING Today stays "other" -> DECIDED (plan, #10057); WARNING needsYouQuiet on an absent member -> comment and test made exact.
- Round 10 (rebase 2): WARNING every-reason test one-way -> FIXED both ways (control: a new engine reason fails it); WARNING stall under a raised ownBound worded by the ownBound -> DECIDED and said in needsYouReason.
- Round 11 (rebase 3): WARNING Dismiss offered for a member off the live roster -> FIXED (no Dismiss there; test with control).
- Round 12 (rebase 4): WARNING an old "elsewhere" dismissal quieted a member off the roster -> FIXED (holds only while present; test with control).
- Round 13 (rebase 5): BLOCKER the squash lost the Browser-check-surface trailers -> FIXED (restored, plus render-phone-taps-5218.js; both gates rc 0); WARNING main's reportsOff (#10422) not laid over -> FIXED (field-drift test, control); two WARNINGs (a dismissed higher reason hides a later stall; a stopped red member has no Dismiss) -> stopped here under the fleet's review cap (13 rounds in all) and carded as kosmos#10519, not built.

**Converged:** No (stopped at the cap with two WARNINGs carded, #10519). No BLOCKER is open.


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
