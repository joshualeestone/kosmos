---
pre_challenge: true
method: challenge-loop
branch: heavyholder-9978
diff_hash: 7bba471851af7f0e29937977c13ac3150e4de044bd0b87cce65cc7f30858776c
validation: passed
subdir_audit: passed
timestamp: 2026-12-11T02:48:59Z
iterations: 12
converged: true
---


## [CHALLENGE-LOOP] Summary

kosmos#9978: `kosmos heavy` shows what holds the machine and at least until when. tools/lib/cut-guard.sh gains
`_kosmos_claim_board`, called by kosmos_claim_machine after every claim and renewal, opt-in by an UNEXPORTED shell
variable; tools/queued-heavy.sh uses it for a main turn, re-announces at each renewal, keeps the time current while
the command renews past the renewer's cap, and says the words once more with no time when the claim lapses. The
release.sh line is not in this branch (its owner decides). Plan: .claude/plans/heavyholder-9978.md.

**Iterations:** 12, alternating opus (odd) and sonnet (even), each a fresh blind agent given the diff, the plan and
the conventions, never the ledger.
**Converged:** Yes. Iterations 8 and 9 had no BLOCKER, WARNING or CONVENTION (converged at 0fa6037753). Validation
there then failed one repo check (#8195 pipefail ratchet: one test line ended a pipe in `grep -q`); the one-line fix
(af291e3220) was reviewed by iteration 10 (sonnet), which had no BLOCKER, WARNING or CONVENTION, on that final head.
No ASKED finding is open.
**Total findings (tags as the reviewers wrote them):** 0 BLOCKERs, 10 WARNINGs, 2 CONVENTIONs, 40 NITs
**Fixed:** the 7 WARNINGs and the CONVENTION of iterations 1-7; most NITs. Iteration 12's three WARNINGs and its CONVENTION were judged (below), not fixed. **Deferred:** the NITs listed below.
**Asked:** 0

## [CHALLENGE-LOOP] Per-iteration breakdown

| Iteration | Model | B | W | C | N | Main finding and fix |
|---|---|---|---|---|---|---|
| 1 | opus | 0 | 1 | 0 | 5 | the until went stale after the renewer stopped (re-announce with no time); mid-letter cut (iconv); empty name; test unset |
| 2 | sonnet | 0 | 1 | 0 | 2 | the last no-time call raced the last timed call (ordered); letter arm TZ; iconv printing nothing |
| 3 | opus | 0 | 1 | 1 | 2 | the helper did not enforce "unexported" (declare -p); plan out of date; leading spaces |
| 4 | sonnet | 0 | 1 | 0 | 3 | the no-time call came up to 30 min early (wait for the claim's expiry); same words; leading - refused |
| 5 | opus | 0 | 1 | 0 | 3 | a cut renewing under the cookie outlived the one expiry read (re-read every 30 s); internal names unset; timing arms |
| 6 | sonnet | 0 | 1 | 0 | 3 | an early break could race the last timed call (3 s pause on every path); renewal arm 10 s |
| 7 | opus | 0 | 1 | 0 | 3 | past the cap the shown time went stale while the cut renewed (said again with its new time); iconv fallback |
| 8 | sonnet | 0 | 0 | 0 | 3 | none above NIT; plan sentence, detached-call bound |
| 9 | opus | 0 | 0 | 0 | 7 | none above NIT; deferred below |
| 10 | sonnet | 0 | 0 | 0 | 3 | none above NIT on the final head; deferred below |
| 11 | opus | 0 | 0 | 0 | 4 | rebuilt on main 12-10 (see below): none above NIT; plan test count and the announce comment fixed |
| 12 | sonnet | 0 | 3 | 1 | 2 | rebuilt head: no NEW actionable finding after dedup and review (below); converged |

## [CHALLENGE-LOOP] Deferred

- [NIT] 9: a claim taken again after the no-time word (a cut step longer than the claim) is not shown again.
- [NIT] 9 and 10: the 3 s pause orders the last two board calls by timing, not by a lock.
- [NIT] 8 and 9: the 80 cut counts characters, the board counts UTF-16 units (emoji); same as the existing 80 cut.
- [NIT] 9 and 10: queued-heavy says "asked the board" even when the helper declined (words iconv empties).
- [NIT] 9: the no-time word reuses the shortened words though 80 would fit.
- [NIT] 9: the no-call arms settle for 1 s; the CONTROL arm shows a call lands, not within 1 s.
- [NIT] 9: the "until is the expiry" arm cannot tell the expiry from now plus the minutes at minute precision.
- [NIT] 10: the waiting renewer seeds its last-said time from the first read, not from the last renewal's.
- [NIT] 10: the stop arm needs the command's shell to start within about 30 s on a loaded box.
Each understates or delays what the board shows, never claims a hold that is not there, or is a test margin.

## [CHALLENGE-LOOP] Tests and validation

Through the heavy queue, from a detached worktree at 0fa6037753: test-queued-heavy-4977 246 OK, 0 BAD (expected
246); test-machine-claim-1962 ALL PASS (35 arms); test-cut-guard 0 failures; test-light-side-4911 0 failures;
test-cut-claim-renew-5134 and test-prepush-wait-6756 all passed. At af291e3220 (the one-line #8195 change, in
test-machine-claim-1962 only): that file ALL PASS (35) under /bin/bash 3.2, and shell.pipefail-ratchet-8195 3 pass.
Validation at af291e3220: pre-pr 653 tests, 651 pass, 0 fail, 2 skipped; validation PASSED for hash ff4e68ed7163. Subdir audit rc 0. Controls run earlier: without the ordered final call the
stop arm failed; without iconv the C-locale arm failed.

## [CHALLENGE-LOOP] Rebuilt on main, 12-10 (iterations 11 and 12)

The reviewed branch (5469142e55, converged at iteration 10) went CONFLICTING on 12-10: main changed
tools/queued-heavy.sh and its test under #10676, #10628 and #10262. The same diff was re-applied on main 448bec1ae as one
commit (8e0617ea5d); the only conflict was the test's EXPECTED count (main 274 + this card's 2 = 276). Because main's queue
changes were new to every reviewer, two more blind rounds ran on the rebuilt head.

- [NIT] 11: plan said 246 arms; fixed to 276. [NIT] 11: the announce block's comment said the label is the name cut to
  80; a line now names the timed label (about 48 characters of name). Fixed in c057b58f73 (comment and plan only).
- [NIT] 11: the stop arm takes about 2 minutes; and [NIT] 11: the post-cap wait seeds its last-said time from its first
  read. Duplicates of iteration 10's deferred NITs (stop arm timing; seed from the first read).
- [WARNING] 12 (tools/queued-heavy.sh, the post-cap word racing a timed call from the loop's last pass): duplicate of the
  deferred "3 s pause orders by timing, not a lock" (9 and 10). Read again: a timed call from the loop is followed by at
  least a 1 s sleep, a re-read, and the 3 s pause before the plain word, about 4 s against a call of about 2 s.
- [WARNING] 12 (cut-guard.sh, no rate limit on board calls): deferred. Every call is one claim or renewal; the only
  setter is queued-heavy (unexported), whose claims come once per renewal (10 min) or per cut step. A looping caller
  that sets the variable does not exist.
- [WARNING] 12 (a label set by local or typeset -g is untested): deferred. bash's declare -p prints the same attribute
  word for them, which is all the gate reads; the reviewer says the same ("not a bug").
- [CONVENTION] 12 (the cut's own line is not in this PR, so the card is met only in part): already so. The PR body has a
  section saying release.sh waits on its owner, and it says "Addresses #9978", not a close.
- [NIT] 12: qh_cur and qh_exp are script globals (harmless, used once); deferred. [NIT] 12: the stop arm's timing
  under load: duplicate of iteration 10's.

Tests on the rebuilt head, through the heavy queue, from a detached worktree at c057b58f73: test-queued-heavy-4977
276 OK, 0 BAD (expected 276); test-machine-claim-1962 ALL PASS (35 arms); test-cut-guard 0 failures;
test-light-side-4911 0 failures; test-cut-claim-renew-5134 and test-prepush-wait-6756 all passed; every file rc 0.
Validation at c057b58f73 (through the queue): 694 tests, 692 pass, 0 fail, 2 skipped, PASSED for hash 7bba471851af.
Subdir audit rc 0. Main moved again to d3e94e980c before this proof: it merges clean and touches none of these files.
