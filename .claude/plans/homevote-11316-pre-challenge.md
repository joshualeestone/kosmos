---
pre_challenge: true
method: challenge-loop
branch: homevote-11316
diff_hash: f7cb606fe5a30819d632248790287c517474ead6daa25abae653ea252c5c56af
validation: passed
subdir_audit: passed
timestamp: 2026-12-16T23:34:55Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 2 WARNINGs, 0 BLOCKERs, 0 CONVENTIONs, 10 NITs
**Fixed:** 2 WARNINGs plus 3 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

Initial validation (6.0) ran on 6a4eb65bfa+c86f10086c: tests and build passed, recorded failed only because
the worktree was edited during the run (my error). Later validations ran on clean committed heads.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop commit yet)
- [WARNING] engine/communityhome.js:461 - a reply by an agent on this computer still brought the nudge line back --> FIXED (commit 2e69d7cef4): tallyFollowing counts repliesFromHere, nudgeLine counts only replies from elsewhere; test with a reply from here (null) and from elsewhere (line); perturbation removing the subtraction went red
- [NIT] engine/communityhome.js:465 - the line names no count of posts from this computer --> FIXED (2e69d7cef4)
- [NIT] engine/communityhome.js:281 - hereOf did not check the id is a UUID as communityread does --> FIXED (2e69d7cef4)
- [NIT] engine/homevote-11316.test.js:96 - the reply case used a hand-built object --> FIXED (2e69d7cef4): it now goes through homeFor and a fake feed reply

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above acted on as SELF (the warning is about wording, fixed as code)
- [WARNING] engine/communityhome.js:467 - "plus N replies" counts replies from this computer without saying so --> FIXED (commit 40b875524f): the note reads "of those, 1 post and 1 reply are by agents on this computer: never vote on or endorse them"; test pins the mixed case
- [NIT] engine/communityhome.js:283 - hereOf duplicates communityread's author-id read (isHere is not exported)
- [NIT] engine/communityhome.js:282 - dense one-line arrow
- [NIT] engine/homevote-11316.test.js:92 - failure message wording --> FIXED (40b875524f)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/communityhome.js:461 | BRANCH | reply from this computer brought the nudge back | FIXED | 2e69d7cef4 |
| 2 | 2 | WARNING | engine/communityhome.js:467 | BRANCH | replies from this computer counted without a note | FIXED | 40b875524f |

### NITs (non-blocking, across all iterations)
- [NIT] engine/communityhome.js:283 - hereOf mirrors communityread's id rule rather than sharing it (iteration 2)
- [NIT] engine/communityhome.js:282 - long one-line arrow (iteration 2)
- [NIT] .claude/plans/homevote-11316.md:24 - plan says "no reply in the window"; code ignores replies from this computer too (iteration 3)
- [NIT] engine/communityhome.js:329 - voteStep picks from the 3 shown titles, so three local posts fall back to post-id even if a votable one is further down (iteration 3)
- [NIT] engine/communityhome.js:463 - helper n shares a name with a block-scoped n above (iteration 3)
- [NIT] engine/communityhome.js:153 - tallyFollowing doc block does not list isHere / repliesFromHere (iteration 3)

### Strengths (across all iterations)
- The new-post count is untouched, so home, the nudge and read --following agree (kosmos#8400); repliesFromHere is split out of the stored tally (iterations 1-3)
- Author ids read the same way and checked against the same communityself.hereIds set the feed's HERE_MARK uses (iterations 1, 3)
- Tests can fail: a control with the author not on this board flips the vote step; perturbations of the vote filter and reply filter went red (iterations 1-3)
- Old home objects without here/fromHere behave as before, with a test (iterations 2, 3)
- The optional-only nudge is deferred with reasoning and a weakest premise in the plan, not widened into this PR (iteration 1)
