---
pre_challenge: true
method: challenge-loop
branch: uihalfstop-9889
diff_hash: 8440a6c5ff3928b46c201f7ec8f4a96c74f8ab92cf0753bc3f653f44669c2f80
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T17:01:33Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 13 (2 BLOCKERs, 11 WARNINGs, 0 CONVENTIONs, 14 NITs)
**Fixed:** 9 | **Deferred:** 4 (one decision, re-raised in rounds 2, 4 and 6, plus one premise named) | **Asked (awaiting user):** 0

Validation: pre-PR subset, 491 tests, 490 pass, 0 fail (one skipped), audit clean, on head 865c8661b4 (queued-heavy run 21:46 CST).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] .github/workflows/ios.yml:639: a half re-run alone was stopped by a failure carried over from an earlier attempt --> FIXED (def9c36c53): count only failures with completed_at >= the attempt's run_started_at
- [WARNING] .github/workflows/ios.yml:639: a failed route (tolerated by design) stopped every half --> FIXED (def9c36c53): route excluded
- [WARNING] .github/workflows/ios.yml:633: actions: read token reachable by the pull request's code through checkout --> FIXED (def9c36c53): persist-credentials false; treeskip prose corrected
- [NIT] ios.yml:629: the 164-minute claim was narrower than measured --> comment rewritten
- [NIT] ios.yml:631: the record job's name unquoted --> comment rewritten
- [NIT] test: why bash -e --> comment added

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ios.yml:~640: a failed sibling half stops the other, hiding its own reds until a re-run --> DEFERRED: it is the saving itself (164 of 218 minutes); recorded in the plan (f596b98f59)
- [NIT] ios.yml: per_page=100, one page (fails safe) --> named in the plan
- [NIT] test: job() parser indent assumption

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ios.yml:641: a hung gh call would hold the Mac until the 75-minute limit --> FIXED (7c16aa535b): per-call limit, a hang runs the half
- [NIT] route excluded by display name --> FIXED (7c16aa535b): test pins route's name
- [NIT] a timed-out job reads cancelled --> named in the plan (f566ecb2eb)
- [NIT] step name does not say NOT TESTED; ui-flaky-count fork-main breadth

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (sibling half, iteration 2)
- [WARNING] ios.yml:630: the Actions API's attempt listing is relied on but unguarded in CI --> DEFERRED: measured live on run 47611554106 attempts 1-4, a live call cannot be a suite test, damage bounded to a wasted re-run; named as the plan's weakest premise with what to watch (ceb2f5462c)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 2 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (the alarm wrapper and its stand-in were written in 7c16aa535b)
- [BLOCKER] ios.yml:645: gh (Go) ignores SIGALRM, so alarm+exec was no limit (reproduced: answered after 4 s) --> FIXED (89fac72f63): perl forks gh, sends TERM then KILL, exits 124
- [BLOCKER] test:93: the stand-in `exec sleep` dies on SIGALRM, so the test certified the false claim --> FIXED (89fac72f63): stand-in ignores ALRM (and one case TERM); perturbed: the alarm-only wrapper now fails at 30.2 s
- [WARNING] plan:43: false statements about the limit --> FIXED (865c8661b4)
- [WARNING] ios.yml:616, 710: fail-fast comments implied fully independent halves --> FIXED (89fac72f63)
- [NIT] EARLY_STOP_TIMEOUT_S unexplained --> comment added; [NIT] fork named main --> plan; [NIT] job names unescaped in ::error:: (internal names only)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (sibling half, iteration 2, deferred)
**Converged**: no new actionable findings.

#### Iteration 7 (sonnet, whole branch, after the replay onto main 4645cf4d5e)
The branch's net change was re-applied onto main as one commit by three-way merge with no conflict (main had gained fix 5: the route step's ui output, the tested job's record, ios-ui-label.yml). One blind reviewer read the whole diff and both workflow files as they now stand.
- [BLOCKER] none. [WARNING] none.
- [NIT] a half that stopped itself is a failed job, so later halves name it in their stop message; no effect on what runs (reasoned). Not changed.
- [NIT] the static test's permissions assertion matches anywhere in the job text (reasoned). Not changed.
- Measured by the reviewer on a real run with four attempts: run_started_at is the attempt's own start, and a job not re-run keeps its earlier completed_at, so a failure carried over does not stop a half on "Re-run failed jobs". All four guards exit 0 (the half-stop node test 4 of 4, treeskip, uiready, uilabel).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios.yml:639 | BRANCH | carried-over failure stops a lone re-run | FIXED | def9c36c53 |
| 2 | 1 | WARNING | ios.yml:639 | BRANCH | route failure stops halves | FIXED | def9c36c53 |
| 3 | 1 | WARNING | ios.yml:633 | BRANCH | token reachable via checkout | FIXED | def9c36c53 |
| 4 | 2 | WARNING | ios.yml:640 | BRANCH | sibling half stops the other | DEFERRED | the saving; in plan |
| 5 | 3 | WARNING | ios.yml:641 | BRANCH | hung gh call holds the Mac | FIXED | 7c16aa535b |
| 6 | 4 | WARNING | ios.yml:630 | BRANCH | API listing unguarded in CI | DEFERRED | weakest premise in plan |
| 7 | 5 | BLOCKER | ios.yml:645 | SELF | gh ignores SIGALRM | FIXED | 89fac72f63 |
| 8 | 5 | BLOCKER | test:93 | SELF | stand-in hid it | FIXED | 89fac72f63 |
| 9 | 5 | WARNING | plan:43 | SELF | false limit prose | FIXED | 865c8661b4 |
| 10 | 5 | WARNING | ios.yml:616 | BRANCH | fail-fast comments | FIXED | 89fac72f63 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- per_page=100 single page (fails safe) (2); job() indent assumption (2, 4); step name lacks NOT TESTED (3); flaky-count fork-main (3, 5); unescaped job names in ::error:: (5); duplicated step in two jobs, guarded by an identity test (4, 6); stand-in uses jq while gh uses gojq, filter uses only common features (6)

### Strengths (across all iterations)
- Fails toward testing on every unreadable, malformed or hung answer; ends failed, never green, so "Re-run failed jobs" picks it up (1-6)
- The test runs the step's own run: block through the step's own --jq filter, with controls that can return the dangerous answer (1, 3, 5, 6)
- Least privilege: actions: read on two jobs, token only in the step, persist-credentials false (2, 4, 6)
