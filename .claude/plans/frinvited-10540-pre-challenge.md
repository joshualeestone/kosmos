---
pre_challenge: true
method: challenge-loop
branch: frinvited-10540
diff_hash: c0334825e2732dd4033ae40630435d7aed17dfa4d5bfdbce3fa28a7feafc0d31
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T23:52:10Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes (iteration 6 raised no new BLOCKER, WARNING or CONVENTION; its one WARNING repeats iteration 3's)
**Total findings:** 11 actionable (0 BLOCKERs, 10 WARNINGs, 1 CONVENTION), plus NITs below
**Fixed:** 7 | **Deferred:** 4 | **Asked (awaiting user):** 0

Final validation: the first 6j run was red on the two browser-check gates (#1720, #2518) only; fixed with trailers on
e56fe232d9 naming the 17-check local run (all green at 599a85a70f), then pre-pr PASSED (554 test files and the
gates), subdir audit clean.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:92257 — frInvitedJoin copied the Join handler's gate --> FIXED (599a85a70f): one pjEnterJoin for both, drift test
- [WARNING] web/index.html:16236 — a guest without Kosmos+ lands on the prompt with no way back to Join after sign-in --> DEFERRED: proposed on the card as a follow-up; recorded in the plan
- [CONVENTION] web/index.html:16224 — header says the copy is Josh's verbatim and "Gate: none, Dynamic: none" --> FIXED (599a85a70f): header names the new line as proposed wording and the dynamic lines
- [NIT] re-run and work Kosmos showing the link (kept, plan), wiring test by regex (kept)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:16240 — run the first-run browser checks before merge --> FIXED: 17 checks ran green at 599a85a70f (render-first-run, click-first-run, contrast and CI's non-showTab selection)
- [WARNING] web/index.html:92260 — the follow-up should be on the card, not only the plan --> FIXED: posted on kosmos#10540
- [NIT] plan test count (fixed), 44px test scope, "both" label

#### Iteration 3
**Reviewer model:** opus
**New findings:** 2 WARNINGs, 1 CONVENTION, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:100097 — on a "both" computer the link ends at the Kosmos+ sign-in --> FIXED (60a1d8fa17) as a pinned test; the behaviour is DEFERRED per Josh's #4356 ruling (sign-in is the last step)
- [WARNING] web/index.html:92258 — without Kosmos+ the Create form remains after closing the prompt --> DEFERRED: same as pressing Join; to be stated in the PR as the main case's known outcome
- [CONVENTION] web/index.html:16228 — the wording confirmation must reach Josh --> FIXED: stated on the card
- [NIT] stale screen comment, inline "marked seen" claim, #3495 comment placement (all fixed 60a1d8fa17); tips not suppressed and no busy state (kept)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:16241 — confirm frFinish calls frEnd(then) --> FIXED (6a81576129): test pins both endings
- [WARNING] web.frinvited-10540.test.js:62 — frEnd test does not cover frFinish's handoff --> FIXED (6a81576129), same test

#### Iteration 5
**Reviewer model:** opus
**New findings:** 1 WARNING (one duplicate of the sign-in follow-up), 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:92265 — fedShow read before the first status tick --> DEFERRED (0fff8f0359): the first tick starts at script load before first run shows, the action runs after frFinish's POST, and unknown fails safe to the prompt
- [NIT] plan test count (fixed), margin, regex tests

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Duplicates of prior findings:** 1 (wording confirmation, iteration 3)
**Self-generated:** 0 of the above
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html:92257 | BRANCH | gate copied from the Join handler | FIXED | 599a85a70f |
| 2 | 1 | WARNING | web/index.html:16236 | BRANCH | no way back to Join after sign-in | DEFERRED | follow-up on the card |
| 3 | 1 | CONVENTION | web/index.html:16224 | BRANCH | header claims verbatim, no dynamic | FIXED | 599a85a70f |
| 4 | 2 | WARNING | web/index.html:16240 | BRANCH | first-run browser checks not run | FIXED | 17 checks green |
| 5 | 2 | WARNING | web/index.html:92260 | BRANCH | follow-up only in the plan | FIXED | card comment |
| 6 | 3 | WARNING | web/index.html:100097 | BRANCH | "both" computer ends at sign-in | FIXED (pinned) / DEFERRED (behaviour) | 60a1d8fa17; Josh #4356 |
| 7 | 3 | WARNING | web/index.html:92258 | BRANCH | Create form after the prompt | DEFERRED | same as pressing Join; PR states it |
| 8 | 3 | CONVENTION | web/index.html:16228 | BRANCH | wording confirmation to Josh | FIXED | card comment |
| 9 | 4 | WARNING | web/index.html:16241 | BRANCH | frFinish handoff unconfirmed | FIXED | 6a81576129 |
| 10 | 4 | WARNING | web.frinvited-10540.test.js:62 | BRANCH | frFinish handoff untested | FIXED | 6a81576129 |
| 11 | 5 | WARNING | web/index.html:92265 | BRANCH | fedShow before the first tick | DEFERRED | plan 0fff8f0359 |

### NITs (non-blocking, across all iterations)
- [NIT] web.frinvited-10540.test.js — lift() ends at the first column-0 brace (iterations 4 and 6)
- [NIT] web/index.html:11428 — margin-top on the button plus the paragraph margin (iteration 5; shots look right)
- [NIT] web/index.html:16238 — no busy state while first run saves (iteration 3)
- [NIT] web/index.html:100266 — first-visit tips can show after this landing (iteration 3)

### Strengths (across all iterations)
- One pjEnterJoin for the Join choice and the link, with a test that the Join gate opens in one place
- Setup ends through frFinish, so every exit guarantee (marked seen, single flight, timeout, Carry on anyway) holds
- Tests run the page's real functions; a real button, 44px, focus ring, styled by its own id
