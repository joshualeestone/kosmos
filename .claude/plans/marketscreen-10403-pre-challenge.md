---
pre_challenge: true
method: challenge-loop
branch: marketscreen-10403
diff_hash: 4e71df7750ef0694e8bd8310d645e704991c1886048df5eddc8e2ea419782444
validation: focused (tools/pre-pr.sh at a9f09d19fa after the rebase, 2026-12-08 00:10: PASSED, 566 test files and the gates; both browser gates green)
subdir_audit: passed
timestamp: 2026-12-07T22:53:14Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, blind, Opus and Sonnet alternating, each reviewing only what this branch adds on top of slice A
(marketfields-10403 at 2e20b89; the hash above is against origin/main, so it covers both, and slice A carries its own proof).
**Converged:** No. Stopped at the 8-round cap (Splinter's standing rule, 10-22 and 10-26: past round 8 only an open
BLOCKER continues). Round 8 found no BLOCKER; its one WARNING was deferred with reasoning below.
**Total findings (approximate for rounds 1 and 2, whose detail is in their commit messages):** 0 BLOCKERs,
about 16 WARNINGs, 0 CONVENTIONs, about 20 NITs.
**Fixed:** every round's WARNINGs except those deferred below | **Deferred:** 3 WARNINGs | **Asked:** 0

**After the loop (not blind-reviewed, stated so):** the design shots showed the from-scratch Team step's Back read
"Choose another kind" while it returns to the marketplace; 8c6c5d3e makes it say "All teams" there (browser check
arms for both labels, red with the label left fixed). 0bcbcff3 and 9d8dfb54 add the three marketplace screens to
docs/browser-checks/mobile-shots.js (the #6206 guard required noServiceWorker on them).

**Validation:** tools/pre-pr.sh at 9d8dfb54, PASSED what it runs: 568 test files, 5172 tests, 0 fail, and the gates
(focused, per Splinter 11-30; CI runs the whole suite). render-marketplace-10403.js 119 pass on chromium and webkit.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** WARNINGs on Back routing read from the switch at press time, Add before the detail loaded, the
filter beside "coming soon", Featured order, a stale route name in the engine header; NITs
**Self-generated:** 0 (no loop commit existed yet)
- [WARNING] web/index.html teamStepBack -- Back decided from MARKET_ON at press time --> FIXED (d3c52902: TEAM_VIA_MARKET, TEAM_BACK)
- [WARNING] web/index.html mk-add -- Add enabled before the team's detail answered --> FIXED (d3c52902)
- [CONVENTION-like NIT] install/kosmos -- cmd_marketplace inside the community comment block --> FIXED (d3c52902)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** WARNINGs on the CLI test not proving the agent token stays out of headers, the no-way-back team step
going elsewhere with the switch on, Add disabled for a workflow team with guided setup only
**Self-generated:** 0
- [WARNING] cli.marketplace-10403.test.js -- token-in-header not asserted --> FIXED (4d3c4943, red when the CLI sent it)
- [WARNING] web/index.html teamStepBack -- no recorded way back --> FIXED (4d3c4943)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 3 WARNINGs, 4 NITs
**Self-generated:** 0 (the W3 comment came from an earlier loop commit; fixed by narrowing the claim)
- [WARNING] install/kosmos cmd_marketplace -- an agent could turn the switch on --> FIXED (e73e52fa: refused before sending; route is the boundary)
- [WARNING] docs/browser-checks/render-marketplace-10403.js -- Back arms did not start from the real team step --> FIXED (e73e52fa)
- [WARNING] web/index.html -- the Back comment over-claimed --> FIXED (e73e52fa, claim narrowed to the one MARKET_ON read)
- [NIT] filter reset on a fresh open --> FIXED; GET error wording --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 1 WARNING, 2 NITs
**Self-generated:** 0
- [WARNING] web/index.html marketRead -- SEEDED_TEAMS cached across a switch change --> FIXED (bd43b469)
- [NIT] web/index.html openMarketTeam -- a key gone from the list left Back dead --> FIXED (bd43b469)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 3 WARNINGs, 3 NITs
**Self-generated:** 1 (a CODE line written by bd43b469, fixed normally, not a prose claim)
- [WARNING] web/index.html marketRead -- the first answer always dropped a list a Team step might show --> FIXED (0d371a25: mark stale, do not drop; MARKET_SEEN starts false)
- [WARNING] web/index.html marketRead -- a failed read kept an "on" list --> FIXED (0d371a25)
- [WARNING] docs/browser-checks/render-marketplace-10403.js -- switch-off arms did not walk the Team step --> FIXED (0d371a25: pick, Create, team step, Back, late answer)
- [NIT] tools.windows-kosmos-cli-verbs-parity.test.js -- reason said person-only --> FIXED (0d371a25)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs, 2 NITs
**Self-generated:** 0
- [WARNING] engine/catalogue.js readTeams -- switch off hides made workflow teams from readers --> DEFERRED: measured, nothing reads a made team by its catalogue key; portraits are copied into each agent's avatar while it is made (tcPortrait). Recorded in the plan.
- [WARNING] web/index.html marketRead -- a tap before the first answer gets the old Team step --> DEFERRED: the safe side; recorded as the plan's second weakest premise
- [NIT] plan numbering and rejected list --> FIXED (2a26237b)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 1 WARNING, 4 NITs
**Self-generated:** 0
- [WARNING] web/index.html team-seeded-go -- a workflow team created from the Team step skips guided setup --> FIXED (c9dc74b5, red with the routing removed)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 1 WARNING, 3 NITs (no BLOCKER: the cap ends the loop)
**Self-generated:** 0
- [WARNING] web/index.html teamStepBack -- the `!b && MARKET_ON` fallback reads off for the milliseconds before the switch answers --> DEFERRED: only for a team step opened from outside the sheet with Back pressed in that window, and it lands on the old Team step, the safe side the plan records

### Final Ledger (WARNINGs and up)

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html | BRANCH | Back read from the switch at press time | FIXED | d3c52902 |
| 2 | 1 | WARNING | web/index.html | BRANCH | Add before the detail answered | FIXED | d3c52902 |
| 3 | 2 | WARNING | cli.marketplace-10403.test.js | BRANCH | token-in-header not asserted | FIXED | 4d3c4943 |
| 4 | 2 | WARNING | web/index.html | BRANCH | no recorded way back | FIXED | 4d3c4943 |
| 5 | 3 | WARNING | install/kosmos | BRANCH | an agent could set the switch | FIXED | e73e52fa |
| 6 | 3 | WARNING | render-marketplace-10403.js | BRANCH | Back arms not from the real team step | FIXED | e73e52fa |
| 7 | 3 | WARNING | web/index.html | BRANCH | Back comment over-claimed | FIXED | e73e52fa |
| 8 | 4 | WARNING | web/index.html | BRANCH | team list cached across a switch change | FIXED | bd43b469 |
| 9 | 5 | WARNING | web/index.html | SELF | first answer dropped a shown list | FIXED | 0d371a25 |
| 10 | 5 | WARNING | web/index.html | BRANCH | failed read kept an on list | FIXED | 0d371a25 |
| 11 | 5 | WARNING | render-marketplace-10403.js | BRANCH | switch-off arms shallow | FIXED | 0d371a25 |
| 12 | 6 | WARNING | engine/catalogue.js | BRANCH | made workflow teams hidden when off | DEFERRED | nothing reads them by key; measured |
| 13 | 6 | WARNING | web/index.html | BRANCH | tap before the first answer | DEFERRED | safe side; plan |
| 14 | 7 | WARNING | web/index.html | BRANCH | Team-step Create skips guided setup | FIXED | c9dc74b5 |
| 15 | 8 | WARNING | web/index.html | BRANCH | fallback reads off before the answer | DEFERRED | safe side; plan |

### NITs deferred (across iterations)
- [NIT] "Ready-made teams are coming soon." also shows on a failed read (matches the existing Team step) (3, 7, 8)
- [NIT] no Try again on a failed detail read (3)
- [NIT] panel max-width; dark values written twice (the twin tools/sync-forced-theme.js keeps) (3, 5)
- [NIT] marketplace.json read on every team read (cheap; mirrors the community switch) (5, 6, 7, 8)
- [NIT] status() counts only "teams" (7)
- [NIT] Add's fallback for a workflow team without guided setup until #10405 merges (8)

### Strengths (across all iterations)
- Switch off returns the held catalogue object unchanged; a bad workflow entry is dropped alone (every round)
- PUT refuses an agent token in header and body, with a control that the person's PUT works (5, 6, 8)
- Tiles are injection-safe: esc/textContent, icon and colour only from fixed sets, a planted-markup arm (4, 5, 7, 8)
- Back destinations recorded on entry, stale list marked rather than dropped (6, 7, 8)

### After the base merged (rebase, no line changed)
The review ran with this branch stacked on marketfields-10403 (PR #10412), so the hash above was first taken over both
branches' commits (f9a4e465...). #10412 merged, and this branch was rebased onto main (82ee1ddf06): git range-diff of the 17
marketscreen commits, old against new, reads `=` for all 17, so no line of this branch changed. The hash was recomputed
over this branch alone against that main. Not re-reviewed: nothing to review changed.

### After the PR opened (CI)
Windows shard 1 was red: every test in cli.marketplace-10403.test.js skips on Windows (they run install/kosmos, the
bash CLI). Fixed by hand in 8ca2f17f66: the file is listed in tools/windows-tests.js ALL_SKIP_OK with the same reason
as its cli.community-* siblings. Re-reviewed 1 round (Sonnet): no BLOCKER, WARNING or CONVENTION; it confirmed the
Windows CLI has no marketplace verb on purpose (tools.windows-kosmos-cli-verbs-parity lists it Mac-only until the
switch is offered to others). The tests that read windows-tests.js pass (58 of 58) and the file's own 4 pass here.
The hash above is over the branch with this fix.

### Rebase onto main after #10405 (guided setup) merged: resolved by hand, re-reviewed 2 rounds
Rebased onto 34eadd9ef3. Conflicts resolved by hand, keeping both sides: cstep's step list and create-back rule (main's
'guided' plus 'market' and 'marketteam'); the #tc-back handler (main's guided-setup Back kept, the non-guided case
calls teamStepBack); mobile-shots.js (main's guided-setup screen and the three market screens).
- The check's no-guided-setup arm deleted window.guidedSetupOpen, which is now a declared global and cannot be
  deleted: it sets it to undefined instead.
- Round 1 (Sonnet, the resolution): [WARNING] guided setup's Back from the marketplace left CREATE_PATH null -->
  FIXED (onBack sets it, as teamStepBack does). Every Back path traced as correct; TEAM_BACK cannot go stale.
- Round 2 (Opus, that fix): [WARNING] no check ran the closure --> FIXED (an arm calls it; a mutant without the
  fix is red on both engines). [NIT] the two Backs could share a helper: left, both are one line.
- Focused tools/pre-pr.sh after the rebase: tests 5782, fail 0; its one red was the surface gate for
  render-guidedsetup-10405.js, which was run on this branch (61 pass) and now carries its trailer. Both gates pass.
- render-marketplace-10403.js 121 pass, render-guidedsetup-10405.js 61 pass, chromium and webkit.

