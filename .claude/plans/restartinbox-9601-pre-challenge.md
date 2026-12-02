---
pre_challenge: true
method: challenge-loop
branch: restartinbox-9601
diff_hash: 32bd057abbf67201600c529f00b7fc29bada7770f78c046394f1542ed2a92330
validation: focused
subdir_audit: passed
timestamp: 2026-12-01T16:23:59Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No: stopped at the 8-round cap (Splinter's standing rule, 2026-10-22 and 10-26: past round 8 only an open BLOCKER continues). No round found a BLOCKER; round 8's one WARNING is fixed.
**Total findings:** 0 BLOCKERs, 15 WARNINGs, 0 CONVENTIONs, about 14 NITs
**Fixed:** 12 | **Deferred:** 3 | **Asked (awaiting user):** 0

Validation is focused (Splinter 11-30, no whole-suite local run): the 19 hook, away and inbox test files (170 tests),
every install/kosmos and Windows CLI reader (258 files, 3245 tests, 0 failed), and yarn test:pre-pr on head d959ccdf31
(1146 tests, 0 failed). Mutants: each guard removed once and a test failed.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/kosmos-report-hook.js - the retry was spent on a prompt whose own report the board did not take --> FIXED (c5796c4602, retry only when verdict.ok)
- [WARNING] engine/kosmos-report-hook.js - the mark was not cleared at SessionEnd or a /clear --> FIXED (c5796c4602)
- [WARNING] engine/kosmos-report-hook.js - a refusal was treated as a miss --> FIXED (c5796c4602), revised in iteration 2
- [WARNING] engine/kosmos-report-hook.js - the comment claimed the retry gives the same greeting --> FIXED (c5796c4602)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/kosmos-report-hook.js - a retry that also misses drops the greeting silently --> DEFERRED: once only by design (plan), stated in the comment, pinned by a test
- [WARNING] engine/kosmos-report-hook.js - a 4xx right after a reboot can be a race --> FIXED (eebaee4f36, only a 200 is an answer)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/kosmos-report-hook.js - the retried summary is counted at the prompt, not the startup --> FIXED (9ac79fea9d, the prefix says counted as of now)
- [WARNING] engine/kosmos-report-hook.awayretry-9601.test.js - no test for a failed proof before the read, or the lost-notice deferral --> FIXED (9ac79fea9d)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/kosmos-report-hook.js - a crash then a resume carried the mark into another session --> FIXED (27116043f1, a resume drops it, a compaction keeps it)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/kosmos-report-hook.js - the prefix did not say the prompt's own message may be counted --> FIXED (62ed89b026), reworded again in ff7738646a after #9605's review
- [WARNING] engine/kosmos-report-hook.js - a 404 from a board too old for the route --> DEFERRED: the hook and the board ship in one build; the route exists since #8548

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs new (1 duplicate of iteration 2's deferral), 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/kosmos-report-hook.js - a startup whose own started report failed is not marked --> DEFERRED and written in the plan's Not changed and on the card: a later as=hook would read the previous session's window

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] server.away-openwork-9239.test.js - no server test that a plain as=hook carries the unanswered line --> FIXED (f7eb8def9a)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/kosmos-report-hook.js | BRANCH | retry spent on a down board | FIXED | c5796c4602 |
| 2 | 1 | WARNING | engine/kosmos-report-hook.js | BRANCH | mark not cleared at session end | FIXED | c5796c4602 |
| 3 | 1 | WARNING | engine/kosmos-report-hook.js | BRANCH | refusal treated as a miss | FIXED | c5796c4602, eebaee4f36 |
| 4 | 1 | WARNING | engine/kosmos-report-hook.js | BRANCH | comment overclaimed | FIXED | c5796c4602 |
| 5 | 2 | WARNING | engine/kosmos-report-hook.js | SELF | second miss silent | DEFERRED | by design, documented, tested |
| 6 | 2 | WARNING | engine/kosmos-report-hook.js | SELF | 4xx race after reboot | FIXED | eebaee4f36 |
| 7 | 3 | WARNING | engine/kosmos-report-hook.js | SELF | counted at the prompt | FIXED | 9ac79fea9d |
| 8 | 3 | WARNING | engine/kosmos-report-hook.awayretry-9601.test.js | BRANCH | two untested paths | FIXED | 9ac79fea9d |
| 9 | 4 | WARNING | engine/kosmos-report-hook.js | SELF | resume carried the mark | FIXED | 27116043f1 |
| 10 | 5 | WARNING | engine/kosmos-report-hook.js | SELF | prefix about this prompt | FIXED | 62ed89b026, ff7738646a |
| 11 | 5 | WARNING | engine/kosmos-report-hook.js | BRANCH | 404 from an old board | DEFERRED | one build |
| 12 | 7 | WARNING | engine/kosmos-report-hook.js | BRANCH | failed started not marked | DEFERRED | plan Not changed, card |
| 13 | 8 | WARNING | server.away-openwork-9239.test.js | BRANCH | plain as=hook untested | FIXED | f7eb8def9a |
| 14 | - | WARNING | engine/rawwrites-8718.test.js | BRANCH | census rose by one (found by test:pre-pr) | FIXED | d959ccdf31 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### Known gaps carried to the card
- The Windows hook drops the mark at SessionEnd and /clear; #9605 (Mac) keeps it across a /clear. Noted on #9601.
- A later as=hook could remind a wait the agent reported this session; the server fix is in #9605's branch.

### NITs (non-blocking, across all iterations)
- [NIT] server.inbox-clocktime-9601.test.js - the one-digit-hour test cannot place a time between the two seeded messages (iterations 1, 3, 7)
- [NIT] server.js - a DST-day clock time reads as setHours does (iterations 1, 7)
- [NIT] engine/kosmos-report-hook.js - the mark's stored time is not read; no expiry (iterations 5, 7)
- [NIT] engine/kosmos-report-hook.js - the prefix "counted as of now" covers the open-work part, not the arrivals window (iterations 3, 7)

### Strengths (across all iterations)
- `answered.ok` is set only on a 200 whose body was read, so an empty answer is never retried (CONTROL test).
- The mark's lifetime is tested at every edge: startup, resume, SessionEnd, /clear, Stop, compaction, a failed report.
- The bare clock time is refused when still ahead today rather than read as yesterday, with a dated-form control.
- Mac and Windows CLI usage and error lines changed in parity.
