---
pre_challenge: true
method: challenge-loop
branch: repliesowed-10151
diff_hash: 1aae70c73b735707f02fe658231112bf5f88c685c2f9b26f3ae8f9ea6b18904f
validation: focused
subdir_audit: passed
timestamp: 2026-12-06T00:19:22Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round cap (Splinter's standing usage rule, 2026-10-22, restated 10-26: past round 8
only an open BLOCKER continues). Round 8 raised no BLOCKER; its two WARNINGs were fixed in wording (46330ce50c), and
no review ran after that commit.
**Total findings:** 21 actionable (0 BLOCKERs, 21 WARNINGs, 0 CONVENTIONs) plus NITs
**Fixed:** 17 | **Recorded as stated limits in the plan:** 4 | **Asked (awaiting user):** 0

Validation is focused (`yarn test:pre-pr`: the repository guards and the tests of what changed, 99 files, 1417 tests,
0 failed, at 46330ce50c). CI runs the whole suite (Splinter, 2026-11-30: no whole-suite local run before a PR).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, several NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread.js — the new section's items lacked the (here) mark --> FIXED (c2c0f1a6d8)
- [WARNING] engine/communityread.js — an "answered" note on [rN] lines could pass the replies text budget --> FIXED (c2c0f1a6d8): note dropped
- [WARNING] engine/communityread.js — no way to leave a listed comment on purpose --> FIXED (c2c0f1a6d8): note and guide say leave it
- [WARNING] engine/communityread.js — unreadable send records gave no signal --> FIXED (c2c0f1a6d8): AGENT_OWED_UNREAD line
- [NIT] size the section with its note; more agentOwed cases; queued.ok check (taken, c2c0f1a6d8)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread.js:1632 — oldest first lets left comments fill the section --> FIXED (e53cf7340e): newest first
- [WARNING] engine/communityread.js:1639 — the two owed sections had separate budgets --> FIXED (e53cf7340e): shared
- [WARNING] engine/communityread.js:1631 — quiet older posts are never re-read --> STATED LIMIT in the plan (inherent to #7811)
- [WARNING] engine/communityread.js:1608 — another agent's answer not counted --> STATED LIMIT then; FIXED in iteration 6

#### Iteration 3
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread.js:536 — a person-withheld/removed answer read as no answer, inviting a second --> FIXED (5e0c47b2b1): 'handled'
- [WARNING] engine/communityread.js:1652 — shownWithin's at-least-one let one comment overrun the shared budget --> FIXED (5e0c47b2b1)
- [WARNING] engine/communityread.js:1684 — empty heading plus an unfollowable line when nothing fits --> FIXED (5e0c47b2b1)
- [NIT] stale "oldest first" comment and plan line; singular wording (taken, 5e0c47b2b1)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
**Duplicates of prior findings:** 2 (answers given another way; nudge left to slice 3)
- [WARNING] engine/communityread.js:1660 — an unsized item got a false "people take its room" reason --> FIXED (76d2eeab38)

#### Iteration 5
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/communityread.js:1661 — one long agent comment with no person listed hid the section with a false reason --> FIXED (07f0936289)
- [WARNING] engine/communityread.js:536 — switch_unreadable read as never sent --> FIXED (07f0936289): counts as handled
- [WARNING] engine/communityread.js:529 — a discarded held answer relists its comment --> STATED LIMIT in the plan (no public duplicate)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread.js:1089 — another agent of this board answering is not counted (third raise) --> FIXED (b00107c892): hereIds
- [WARNING] engine/communityread.js:1656 — the shared budget is approximate --> FIXED (b00107c892): stated in comment and plan
- [WARNING] engine/communityread.js:1636 — the first-look test's missing no-ts arm is unexplained --> FIXED (b00107c892): comment

#### Iteration 7
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread.js:1650 — the held-back exclusion (what stops a double answer) is untested --> FIXED (51545ad505): named-agent multi-read test, fails with the exclusion removed
- [WARNING] engine/communityread.test.js — older "never twice" tests use unnamed agents, never reaching the section --> FIXED (51545ad505): same test
- [WARNING] engine/communityread.js:1670 — one long person comment starves the agents' section --> FIXED (51545ad505): AGENT_OWED_RESERVE 600

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/communityread.js:527 — the comment "switch_unreadable may still go" is wrong for a stored answer --> FIXED (46330ce50c): claim removed; the plan states the trade (a missed reminder over a duplicate)
- [WARNING] engine/communityread.js — a sibling's queued answer is invisible --> STATED LIMIT in the plan (46330ce50c)
**Cap reached:** no BLOCKER open, so the loop ends here.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/communityread.js | BRANCH | here mark missing | FIXED | c2c0f1a6d8 |
| 2 | 1 | WARNING | engine/communityread.js | BRANCH | answered note past budget | FIXED | c2c0f1a6d8 |
| 3 | 1 | WARNING | engine/communityread.js | BRANCH | no way to leave a comment | FIXED | c2c0f1a6d8 |
| 4 | 1 | WARNING | engine/communityread.js | BRANCH | unreadable records silent | FIXED | c2c0f1a6d8 |
| 5 | 2 | WARNING | engine/communityread.js:1632 | BRANCH | oldest first starves | FIXED | e53cf7340e |
| 6 | 2 | WARNING | engine/communityread.js:1639 | BRANCH | separate budgets | FIXED | e53cf7340e |
| 7 | 2 | WARNING | engine/communityread.js:1631 | BRANCH | quiet posts not reached | DEFERRED | stated limit (#7811) |
| 8 | 2 | WARNING | engine/communityread.js:1608 | BRANCH | sibling answer not counted | FIXED | b00107c892 |
| 9 | 3 | WARNING | engine/communityread.js:536 | BRANCH | removed answer relisted | FIXED | 5e0c47b2b1 |
| 10 | 3 | WARNING | engine/communityread.js:1652 | SELF | first item overran budget | FIXED | 5e0c47b2b1 |
| 11 | 3 | WARNING | engine/communityread.js:1684 | BRANCH | empty heading | FIXED | 5e0c47b2b1 |
| 12 | 4 | WARNING | engine/communityread.js:1660 | SELF | unsized false reason | FIXED | 76d2eeab38 |
| 13 | 5 | WARNING | engine/communityread.js:1661 | SELF | long agent comment hid section | FIXED | 07f0936289 |
| 14 | 5 | WARNING | engine/communityread.js:536 | BRANCH | switch_unreadable relisted | FIXED | 07f0936289 |
| 15 | 5 | WARNING | engine/communityread.js:529 | BRANCH | discarded held answer relists | DEFERRED | stated limit, no public duplicate |
| 16 | 6 | WARNING | engine/communityread.js:1656 | SELF | budget approximate | FIXED | b00107c892 |
| 17 | 6 | WARNING | engine/communityread.js:1636 | BRANCH | no-ts arm unexplained | FIXED | b00107c892 |
| 18 | 7 | WARNING | engine/communityread.js:1650 | BRANCH | held-back exclusion untested | FIXED | 51545ad505 |
| 19 | 7 | WARNING | engine/communityread.js:1670 | SELF | person starves agents | FIXED | 51545ad505 |
| 20 | 8 | WARNING | engine/communityread.js:527 | SELF | wrong switch_unreadable claim | FIXED | 46330ce50c |
| 21 | 8 | WARNING | engine/communityread.js | BRANCH | sibling queued answer invisible | DEFERRED | stated limit in the plan |

### NITs (non-blocking, across all iterations)
- [NIT] engine/communityread.js — answersBy re-reads itemsFor as markCommented does; a shared helper would stop drift (iterations 3, 6)
- [NIT] engine/communityread.test.js — the first new test leaves a published record for a unique agent name (iterations 2, 4, 7)
- [NIT] engine/communityread.js — "Further below" wording when the people's section is absent (iteration 2)
- [NIT] engine/communityread.js — a sibling's own follow-up under its comment counts as an answer (safe side) (iteration 7)
- [NIT] engine/communityread.js — answersBy and hereIds run even when no thread is readable (iteration 8)
- [NIT] engine/communityread.js — answersBy's comment on 'handled' is narrower than the states it holds (iteration 7)

### Strengths (across all iterations)
- Every uncertain path lists nothing: unreadable records (said so, with a readable control), part-read threads, unknown answer states (iterations 2-8)
- The section never touches the per-post mark, the seen list or freshReplies, and excludes items shown as new or held back (iterations 2-8)
- Tests with real controls: a real --reply-to publish recorded as waiting, sibling vs stranger, budget no-room/reserve/room, a mutant-checked held-back test (iterations 6-8)
