---
pre_challenge: true
method: challenge-loop
branch: guestbatch-10536
diff_hash: 75316849791ed1529cfbb47d7049e0e5661affb8a8875f661d043efff3e9a1a1
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T00:24:24Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes (iteration 6 raised no new BLOCKER, WARNING or CONVENTION; its three WARNINGs repeat ledger entries 3, 6 and 7)
**Total findings:** 13 actionable (0 BLOCKERs, 12 WARNINGs, 1 CONVENTION), plus NITs below
**Fixed:** 8 | **Deferred:** 5 | **Asked (awaiting user):** 0

The branch carries four changes already reviewed to convergence on their own branches (#10536 6 rounds,
#10540 6, #10538 8, #10537 built on #10538), applied clean on main 07918c3fbb as one commit each, per Splinter
17:59 (one pull request so the four do not force each other to rebase and re-run CI). This loop reviewed the
combined diff, focused on where they meet.

Final validation: the first 6j run was red on the browser-check surface gate (#2518) only; fixed with
Browser-check-surface trailers on f8278225f3 (both named checks passed on this branch), then pre-pr PASSED
(564 test files and the gates), subdir audit clean. Browser checks run locally on this branch: 11 at 57d49ac8a8
(497 PASS, 0 FAIL), 6 at 3c518d17e9 (0 FAIL), render-fed-plus-gate at 3fc904459c (all arms passed).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 2 WARNINGs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:92716 — a guest who signs in from the prompt is not brought back to Join; the #10540 plan said #10537 did it --> FIXED (bbfb630a63): plan sentence corrected; the return itself DEFERRED as the follow-up on the #10540 card
- [WARNING] web/index.html:45673 — the sign-in shows on a computer already signed in (a lapsed account) and its email step is taken away by the next paint --> FIXED (bbfb630a63): hidden when the Kosmos+ section read it signed in; email step only when /api/remote says not
- [NIT] closest('p') could throw (fixed), shot comment order (fixed), invitation names the sender (kept), iPhone line (#10542, Renet's)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 4 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:94317 — the invitation lists the relay's sign-up steps --> DEFERRED: Splinter 16:32 ruling, #10538's recorded residual
- [WARNING] web/index.html:94317 — three codes in one invitation --> FIXED (3c518d17e9): "That is not the invite code below."
- [WARNING] web/index.html:92768 — focus gap during the sign-in's read --> DEFERRED: not an issue, settingsGo focuses the Kosmos+ section before the fetch
- [WARNING] web/index.html:45664 — PLUS_ENROLLED unknown before Settings is opened --> DEFERRED: pressing it lands on the computer's own Kosmos+ section, which shows its state
- [CONVENTION] web/index.html:16236 — unconfirmed button wording --> duplicate of #10540's recorded card comment (confirmed resolved)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 3 WARNINGs, 4 NITs
**Self-generated:** 1 of the above (the PLUS_ENROLLED write, added in iteration 1)
- [WARNING] docs/browser-checks/render-fed-plus-gate.js:1 — no browser check for the sign-in --> FIXED (57b8e83e3e): arm 8c, red when the trap drops the sign-in
- [WARNING] web/index.html:92292 — no browser check for first run's invited link --> FIXED (57b8e83e3e): arm 11 with Kosmos+ control, red when the link's action is removed
- [WARNING] web/index.html:61355 — PLUS_ENROLLED written before the stale-answer check --> FIXED (57b8e83e3e)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 1 WARNING, 1 CONVENTION, 3 NITs (2 WARNINGs repeat entries 3 and 6)
**Self-generated:** 0 of the above
- [WARNING] web/index.html:45677 — PLUS_ENROLLED can stay true after a sign-out elsewhere --> DEFERRED: only the shortcut hides; Sign up lands on the same section with its own sign-in
- [CONVENTION] web/index.html:12751 — the class's colour and size are overridden by the id rule --> DEFERRED: the class supplies the focus ring's width and style

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 new WARNINGs (2 repeat entries 6 and 3), 4 NITs taken as fixes
**Self-generated:** 1 of the NITs (the sign-in's own PLUS_ENROLLED write, added in iteration 3)
- [NIT] the sign-in's own write bypassed the epoch check (removed), email step only while still on the section, header names the both-computer ending --> FIXED (3fc904459c)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Duplicates of prior findings:** 3 (both-computer ending, PLUS_ENROLLED unknown, relay steps)
**Self-generated:** 0 of the above
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html:92716 | BRANCH | no way back to Join after sign-in; plan said otherwise | FIXED (plan) / DEFERRED (return) | bbfb630a63; follow-up on #10540 |
| 2 | 1 | WARNING | web/index.html:45673 | BRANCH | sign-in shown on a signed-in computer | FIXED | bbfb630a63 |
| 3 | 2 | WARNING | web/index.html:94317 | BRANCH | relay sign-up steps in the invitation | DEFERRED | Splinter 16:32 |
| 4 | 2 | WARNING | web/index.html:94317 | BRANCH | three codes in one invitation | FIXED | 3c518d17e9 |
| 5 | 2 | WARNING | web/index.html:92768 | BRANCH | focus gap during the sign-in's read | DEFERRED | settingsGo focuses the section |
| 6 | 2 | WARNING | web/index.html:45664 | BRANCH | signed-in state unknown before Settings | DEFERRED | lands on its own Kosmos+ section |
| 7 | 1 | WARNING | web/index.html:100136 | BRANCH | both computer ends at sign-in | DEFERRED | Josh #4356; pinned by test; PR states it |
| 8 | 3 | WARNING | docs/browser-checks/render-fed-plus-gate.js:1 | BRANCH | no browser check for the sign-in | FIXED | 57b8e83e3e |
| 9 | 3 | WARNING | web/index.html:92292 | BRANCH | no browser check for the invited link | FIXED | 57b8e83e3e |
| 10 | 3 | WARNING | web/index.html:61355 | SELF | PLUS_ENROLLED before the epoch check | FIXED | 57b8e83e3e |
| 11 | 4 | WARNING | web/index.html:45677 | BRANCH | stale true after sign-out elsewhere | DEFERRED | Sign up reaches the same sign-in |
| 12 | 4 | CONVENTION | web/index.html:12751 | BRANCH | overridden class rules | DEFERRED | class supplies the focus ring |
| 13 | 5 | NIT->fix | web/index.html:92727 | SELF | sign-in's own write and section guard | FIXED | 3fc904459c |

### NITs (non-blocking, across all iterations)
- [NIT] web/index.html:94306 — the invitation asks the sender by name (iteration 1, kept: plan)
- [NIT] ios/Kosmos/ProjectInfoView.swift:134 — iPhone wording, #10542 (iterations 1, 3)
- [NIT] web/index.html:45671 — typeof guard on PLUS_ENROLLED is for lifted tests (iteration 6)
- [NIT] web.frinvited-10540.test.js:63 — slice anchored on formatting (iteration 4)
- [NIT] docs/browser-checks/mobile-shots.js:1639 — the shot calls showPlusGate directly (iteration 3)

### Strengths (across all iterations)
- One pjEnterJoin for the Join choice and first run's link, with a test that the Join prompt opens in one place
- The prompt's note, Sign up and sign-in all derive from the same member and signed-in state; the Tab trap skips a hidden row
- Every new browser arm was turned red by breaking the page and green on the restored page
