---
pre_challenge: true
method: challenge-loop
branch: gatenoline-9679
diff_hash: 21404f8ebbc4da538aaf73bd19f48a4a879b9c0a7b7a7ab01773b25f3b80da2c
validation: passed (tools/test-tunnel-handshake-gate.sh 80/80 rc 0 on e68a00bc84; test-sleep-control-guard-6710.sh clean; real runs on Mortals by Baron Draxum on 8e6e816b73, whose gate code is identical to e68a00bc84 apart from comments)
subdir_audit: passed (no subdirectory CLAUDE.md changed)
timestamp: 2026-12-02T12:29:25Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round cap (Splinter's usage rule of 2026-10-22, restated by Splinter at 06:25
today: "round 8 is the last unless it finds a BLOCKER"). Round 8 found no BLOCKER; its two WARNINGs were acted on.
**Total findings:** 22 actionable (2 BLOCKERs, 18 WARNINGs, 2 CONVENTIONs-as-warning) plus NITs
**Fixed:** 20 | **Deferred/noted:** 2 | **Asked (awaiting user):** 0

Validation: the gate's own suite, 80 rows, rc 0, with mutants checked: deleting the pre-start wait turns 2 rows red;
putting back iteration 6's condition (no answer counts as still answering) turns 40 rows red; giving up on the first
answering visit turns the wait-then-PASS row red. Real runs on Mortals (Baron, 06:18 to 06:21, gate 8e6e816b73):
0.8.41 alone PASS by its line; 0.8.42 with 0.8.41 as control PASS by a visit; a silent stand-in FAIL at "dial, auth
or serve" in 107 s, including right after a control served the page. Since 8e6e816b73 only comments, the plan and a
test comment changed (checked: the gate with comment lines stripped is identical).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- WARNINGs on wording and labels of the new fail and ok lines --> FIXED (b434650a63). No pass/fail behaviour change.

#### Iteration 2
**Reviewer model:** sonnet
- [WARNING] a visit cannot tell this connector's tunnel from one the relay still serves from the last attempt -->
  FIXED (7fd7dfc083): pre-start check, and a visit counts only while this connector runs.
- [WARNING] the probe ran before the exited check --> FIXED (7fd7dfc083).
- NITs: split comment, repeated step in WHY, sticky wrong-page, plan wording --> fixed.

#### Iteration 3
**Reviewer model:** opus
- [BLOCKER] a bare `sleep 60 &` in the test breaks the #6710 sleep guard --> FIXED (4a79937f5f): perl wait.
- [WARNING] the quiet-control PASS row never ran its control --> FIXED: candidate fails first, PASS on a RETRY.
- [WARNING] the silent-around-quiet row cannot go red --> noted in the test and plan (wording check only).
- [WARNING] wait-then-proceed path untested --> FIXED: run_linger 5 row.
- [WARNING] visit rows timing under load --> FIXED (later set back to 3 s in iteration 5 after re-derivation).
- [WARNING] the pre-start CANNOT TELL dropped the first control's renewal --> FIXED: keep_renewed_cert.

#### Iteration 4
**Reviewer model:** sonnet
- [WARNING] the wait-then-PASS row passed with the wait deleted --> FIXED (6c8c18d79d): the gate says when it waits;
  the row asserts that line and a first-attempt PASS.
- NITs: atomic stub page writes --> fixed; others noted.

#### Iteration 5
**Reviewer model:** opus
- [WARNING] the exit path still guessed dial-auth with no ended session --> FIXED (23b6ee1b07): "ticket, dial or
  auth"; one that died just after a visit reached its page says so.
- NITs: comment wording, plan wording, rows back to 3 s, linger argument comment --> fixed.

#### Iteration 6
**Reviewer model:** sonnet
- [WARNING] one transient miss ended the pre-start wait --> "fixed" (5016676ac6) by treating no answer as unknown.
  SELF-GENERATED REGRESSION: reverted in iteration 7.
- [WARNING] the visit comment overstated exclusivity (identity copy on another machine) --> FIXED: header and plan.
- [WARNING] the deadline classified from a log read before a 5 s visit --> FIXED: read again.

#### Iteration 7
**Reviewer model:** opus
- [BLOCKER] the relay closes a no-tunnel visit WITHOUT an answer (kosmos-relay serve.rs place_visitor), so
  iteration 6's rule would have held every build at CANNOT TELL on the real relay --> FIXED (8e6e816b73): any visit
  without the session page is a miss, two in a row end the wait; the stand-in server closes without an answer too.
- [WARNING] plan premise said the relay answers error pages --> FIXED.
- [WARNING] header text mismatched the code --> FIXED.
- [NIT] classify WHY on a flap-summary line repeats the summary --> noted (wording only).

#### Iteration 8
**Reviewer model:** sonnet
- [WARNING] the two misses are back to back, so the "dropped probe" reason in the comment did not hold --> FIXED in the
  comment (e68a00bc84). A `sleep 1` was considered and rejected: it changes behaviour after Baron's real runs, with
  prod held on this PR.
- [WARNING] silent-around-quiet row is wording only, plan claimed more --> FIXED in the plan.
- [NIT] no stand-in mode for the relay's #1330 hold --> noted in the plan as reasoned, not tested.
- [NIT] mode file truncating writes in run() --> noted; a mid-write read reads as a miss, which is safe.

### Final Ledger

| # | Iter | Category | Origin | Description | Status | Resolution |
|---|------|----------|--------|-------------|--------|------------|
| 1 | 2 | WARNING | BRANCH | stale relay tunnel could pass a silent connector | FIXED | 7fd7dfc083 |
| 2 | 3 | BLOCKER | BRANCH | bare sleep control breaks #6710 guard | FIXED | 4a79937f5f |
| 3 | 4 | WARNING | BRANCH | wait-then-PASS row could not go red | FIXED | 6c8c18d79d |
| 4 | 5 | WARNING | BRANCH | exit path guessed the step | FIXED | 23b6ee1b07 |
| 5 | 6 | WARNING | SELF | no answer treated as still answering | REVERTED | 8e6e816b73 |
| 6 | 7 | BLOCKER | SELF | iteration 6 rule holds every build on the real relay | FIXED | 8e6e816b73 |
| 7 | 8 | WARNING | BRANCH | back-to-back misses vs comment | FIXED (comment) | e68a00bc84 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, for the card)
- classify WHY on a "session ended N more time(s)" summary line repeats the whole line (iteration 7)
- no stand-in mode for the relay's #1330 hold (iteration 8)
- run()/run_linger write the mode file with a truncating echo (iteration 8)
- the pre-start misses are back to back; spacing them a second apart would tolerate a dropped probe (iteration 8)

### Strengths (across all iterations)
- A visit counts as up only with a 200 and the session page title, while this connector is alive before and after.
- The failure step is never guessed: "ticket, dial or auth", "dial, auth or serve", or serve on a seen wrong page.
- The stand-in serves a page only while its writer lives and closes without an answer like the real relay.
