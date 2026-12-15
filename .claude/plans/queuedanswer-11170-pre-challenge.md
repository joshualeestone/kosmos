---
pre_challenge: true
method: challenge-loop
branch: queuedanswer-11170
diff_hash: 67c97cb6c3fc4ea10a55571d8205ea1ad7fc822f65952afc60329278a5762f98
validation: passed
subdir_audit: passed
timestamp: 2026-12-15T16:06:00Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes. Round 8 (whole branch) found no BLOCKER, WARNING or CONVENTION.
**Total findings:** 0 BLOCKERs, 12 WARNINGs, 2 CONVENTIONs, 23 NITs
**Fixed:** 10 WARNINGs and 1 CONVENTION | **Deferred:** 2 WARNINGs and 1 CONVENTION (accepted trade-offs, written into the plan; the unbounded-wait one also goes to a follow-up card) | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread.js:535 (reasoned) - for a person, `switch_unreadable` and `policy_unreadable` counted as handled, though their words say send it again, so a must-answer person was hidden for good --> FIXED (1f401a4d96): a person mode on the lookup
- [WARNING] engine/communityread.js:1076 and the plan - claimed an answer that never goes brings the comment back --> FIXED (1f401a4d96)
- [WARNING] engine/community-11170.test.js - nothing drove freshReplies end to end --> FIXED (1f401a4d96): an end-to-end test in communityread.test.js
- [NIT] answersBy cost per nudge pass; partly unreadable records hide; another agent's answer (comment added)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread.js:397 (reasoned) - `refused_not_company` (send it with --public) hid a person --> FIXED (2bc4f05e2f)
- [WARNING] engine/communityread.js:541 - `unreadable` had no row in the state table --> FIXED (2bc4f05e2f)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread.js:550 (reasoned) - an answer the community refused hid the person, though nothing was public --> FIXED (943be71538): `refused` is no answer for a person
- [NIT] plan wording, the #10151 comment, several answers to one comment (now in the plan), more table rows (added)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread.js:541 (reasoned) - a waiting answer hides a person with no bound --> DEFERRED: deliberate, an answer written meanwhile would go out beside it (the double public answer this card is about); written into the plan
- [WARNING] engine/communityread.js:547 - the `_unsure` pair counted as handled --> FIXED (5935cbcc3c): kept handled (a choice either way), pinned in the table
- [WARNING] plan cost wording --> FIXED (5935cbcc3c)
- [CONVENTION] the read's two callers only checked by source text --> FIXED (5935cbcc3c): readReplies end-to-end test

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread.js:1102 (reasoned) - handled or waiting people never reach /api/community/sent's unanswered list --> DEFERRED: each handled state is somebody's choice and a waiting one is an answer that exists; a quiet nudge channel is a bigger change; written into the plan
- [CONVENTION] source-regex caller guard is brittle --> DEFERRED: a tripwire with a count; hardened in iteration 6
- [NIT] two test arms lacked their own fixture checks (added); plan wording (fixed)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] plan (reasoned) - the unbounded wait should be a follow-up card, not prose only --> DEFERRED to a follow-up card, filed with the PR
- [WARNING] engine/community-11170.test.js:195 - the caller regex stops at the first parenthesis --> FIXED (9f5d03d2c0): parenthesis matching, checked against its own fixture
- [NIT] rename forAgents (done); sweep every exported state (done); comment wording (fixed)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/communityread.js:1346 (reasoned) - the nudge's regular line still named a new comment with a queued answer --> FIXED (cce1cda664): freshReplies' owed items leave out a comment this board has an answer to
- [NIT] comment wrap and wording (rewritten); refused-loop wording in the plan (fixed); sweep test title (fixed)

#### Iteration 8 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [NIT] answerOf built once per pass can be one pass stale (safe direction); the unconfirmed states wait too (added to the plan); the scan's exclusion prefix; counts not re-run
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/communityread.js:535 | BRANCH | unreadable-setting answers hid a person | FIXED | 1f401a4d96 |
| 2 | 1 | WARNING | engine/communityread.js:1076 | BRANCH | never-went claim overstated | FIXED | 1f401a4d96 |
| 3 | 1 | WARNING | engine/community-11170.test.js | BRANCH | no freshReplies test | FIXED | 1f401a4d96 |
| 4 | 2 | WARNING | engine/communityread.js:397 | BRANCH | refused_not_company hid a person | FIXED | 2bc4f05e2f |
| 5 | 2 | WARNING | engine/communityread.js:541 | BRANCH | unreadable not pinned | FIXED | 2bc4f05e2f |
| 6 | 3 | WARNING | engine/communityread.js:550 | BRANCH | refused hid a person | FIXED | 943be71538 |
| 7 | 4 | WARNING | engine/communityread.js:541 | BRANCH | waiting hides with no bound | DEFERRED | plan: deliberate |
| 8 | 4 | WARNING | engine/communityread.js:547 | BRANCH | unsure pair | FIXED | 5935cbcc3c |
| 9 | 4 | WARNING | plan | BRANCH | cost wording | FIXED | 5935cbcc3c |
| 10 | 4 | CONVENTION | engine/community-11170.test.js | BRANCH | read callers by text only | FIXED | 5935cbcc3c |
| 11 | 5 | WARNING | engine/communityread.js:1102 | BRANCH | off the unanswered list | DEFERRED | plan: accepted |
| 12 | 5 | CONVENTION | engine/community-11170.test.js | BRANCH | brittle regex | DEFERRED | hardened in 9f5d03d2c0 |
| 13 | 6 | WARNING | plan | BRANCH | follow-up card | DEFERRED | card with the PR |
| 14 | 6 | WARNING | engine/community-11170.test.js:195 | BRANCH | regex stops at first paren | FIXED | 9f5d03d2c0 |
| 15 | 7 | WARNING | engine/communityread.js:1346 | BRANCH | nudge line named answered comment | FIXED | cce1cda664 |

### Measured
- engine/community-11170.test.js 7/7 and engine/communityread.test.js 154/154.
- 16 community read, status, nudge and home test files pass.
- Mutants, each caught:
  - personOwed ignoring the records;
  - each read caller and freshReplies not passing them;
  - the person mode dropped;
  - the regular line naming an answered comment.
- Validation passed at diff hash 67c97cb6c3fc.

### Strengths
- The agent-side meaning of answersBy is unchanged, pinned per state for 20 states plus every exported state (iterations 4, 7, 8).
- A queued answer is never public evidence, so the nudge keeps its record and tell history (iterations 1, 6, 8).
- Every new assertion has a control that comes out the other way (iterations 5, 7, 8).
