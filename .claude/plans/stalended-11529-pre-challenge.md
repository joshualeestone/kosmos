---
pre_challenge: true
method: challenge-loop
branch: stalended-11529
diff_hash: 6b8846c9498070552b6021dd8dc9e365343205ed51bff0b87ee7c24e250c9166
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T14:57:12Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes. Iteration 4 returned no BLOCKER, WARNING or CONVENTION (a 6d convergence); its NITs were applied in 74c67d5b40 (a test anchor and one plan sentence), and 6j validated that HEAD.
**Total findings:** 6 (1 BLOCKER, 5 WARNINGs, 0 CONVENTIONs), plus 12 NITs
**Fixed:** 5 | **Deferred:** 1 | **Asked (awaiting user):** 0

Stacked on signin-flake-11265 (PR #11530); every reviewer diffed against origin/signin-flake-11265 and read the base as context. The hash above is over origin/main...HEAD, as the gate computes it.

Validation: 6.0 at 4b0dde45cb, 4877 pass, 0 fail. 6g at 99ebc89cee (4878/0), 615fa6d349 (4878/0), b2b4d02e5a (4913/0). 6j at 74c67d5b40: 4913 pass, 0 fail, audit clean, tree clean. Browser check render-signin-again-11265.js clean on every run (5, 5, 3, 3 runs; 76 or 77 passes each); render-acct-stop-focus-4271 and render-muse-signin-3939 clean at 4b0dde45cb.

Controls: #11530's page fails every #11529 unit arm and browser arm 3a6. The one-counter version (4b0dde45cb) fails the late-connected-after-start arm, the iteration 1 BLOCKER. With no start bump, the start arms fail and the refused-Stop arm passes. Capturing the counters once per watch fails the refused-Stop arm; dropping every answer after any start fails the next-tick and CONTROL arms.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (ITER_COMMITS empty)
- [BLOCKER] web/index.html:36780 -- one shared counter lets a late connected from an earlier sign-in paint a false Connected over a new one, hide its panel and stop its poll --> FIXED (99ebc89cee: separate ACCT_FLOW_START that drops everything, connected included)
- [WARNING] web.flowpoll-4275.test.js:354 -- new-start arm called acctAddStart while the first sign-in was live (unreachable); no late-connected arm --> FIXED (99ebc89cee: first sign-in ends first; late-connected arm added)
- [WARNING] render-signin-again-11265.js:242 -- 3a5 comment stated the old live-step-only rule --> FIXED (99ebc89cee)
- [WARNING] render-signin-again-11265.js:295 -- "next poll keeps it" could not fail --> FIXED (99ebc89cee: removed; the teardown that proves the poll lives is labelled as the assertion)
- [WARNING] plan -- "the next answer paints" untested --> FIXED (99ebc89cee: next-tick arms; strengthened in b2b4d02e5a)
- [NIT] plan said the start bump matched first run (it did not); [NIT] read counter installed only by 3a4, moved to setup; [NIT] failure message wording

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the start-bump line, written by 99ebc89cee; a code line, fixed normally)
- [WARNING] web/index.html:36988 -- "no poll is out during a start" was reasoned, not enforced --> FIXED (615fa6d349: second ACCT_FLOW_START bump after the answer, pinned)
- [WARNING] web/index.html:36783 -- a poll asked during the Stop request dropped by the second bump, not tested here --> DEFERRED: that is #11530's in-flight bump, covered by its unit arm "a live-step answer asked while the Stop was out is dropped when the sequence moves in flight"; this branch only widens which phases drop
- [NIT] long 3a5 comment line (re-wrapped, 615fa6d349); [NIT] counter wrapper precondition; [NIT] header comment's connected claim covered by the #11265 arm

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the next-tick arms, written by 99ebc89cee; test code, fixed normally)
- [WARNING] web.flowpoll-4275.test.js:365 and :403 -- next-tick checks could not tell a painted answer from a dropped one (the repeat check hid it) --> FIXED (b2b4d02e5a: next answer is idle and must end the flow; both perturbations above now fail)
- [NIT] "Start is enabled only when no poll runs" false (comment and plan corrected, b2b4d02e5a); [NIT] pin read comments (stripped); [NIT] README row (updated); [NIT] wrapper timing (no change)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** -- no new actionable findings.
- [NIT] stale Connected window during a start request (named in the plan as a known gap, 74c67d5b40); [NIT] pin anchor weaker than its title (anchored on the early returns and the paint, 74c67d5b40); [NIT] plan Tests wording; [NIT] harness bumps by hand (the #11265 source pin covers the handler)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | web/index.html:36780 | BRANCH | late connected after a new start paints a false Connected | FIXED | 99ebc89cee |
| 2 | 1 | WARNING | web.flowpoll-4275.test.js:354 | BRANCH | unreachable start order; no late-connected arm | FIXED | 99ebc89cee |
| 3 | 1 | WARNING | render-signin-again-11265.js:242 | BRANCH | 3a5 comment stale | FIXED | 99ebc89cee |
| 4 | 1 | WARNING | render-signin-again-11265.js:295 | BRANCH | vacuous next-poll assertion | FIXED | 99ebc89cee |
| 5 | 1 | WARNING | plan | BRANCH | next-answer-paints premise untested | FIXED | 99ebc89cee |
| 6 | 2 | WARNING | web/index.html:36988 | SELF | start-in-flight premise reasoned only | FIXED | 615fa6d349 |
| 7 | 2 | WARNING | web/index.html:36783 | BRANCH | in-flight Stop bump untested here | DEFERRED | covered by #11530's arm |
| 8 | 3 | WARNING | web.flowpoll-4275.test.js:365 | SELF | next-tick checks vacuous under the repeat check | FIXED | b2b4d02e5a |

### NITs (non-blocking, across all iterations)
- plan start-bump parity wording (1, fixed); read counter at setup (1, fixed); failure message wording (1)
- 3a5 line wrap (2, fixed); wrapper precondition (2); header comment coverage (2)
- false Start-enabled premise (3, fixed); pin read comments (3, fixed); README row (3, fixed); wrapper timing (3)
- stale Connected during a start request (4, documented); pin anchor (4, fixed); plan Tests wording (4); harness bumps by hand (4)

### Strengths (across all iterations)
- Two counters with different rules: a start drops everything older, a Stop keeps a late connected (iterations 2, 3, 4)
- Every dropped answer comes from a live interval, so a later answer always replaces it (iterations 3, 4)
- Unit arms run the page's own functions with a gated fetch and a CONTROL that can paint the dangerous state (iterations 1, 2)
- Arm 3a6 waits on the page reading the held body, not on a guessed delay, and ends by proving the poll is alive (iterations 2, 4)
