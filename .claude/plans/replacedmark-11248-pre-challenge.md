---
pre_challenge: true
method: challenge-loop
branch: replacedmark-11248
diff_hash: 6d95fcbe88f5bc5d18785e017f7df9735ef383d384c2933f9ef1b6912f2ff54f
validation: passed
subdir_audit: passed
timestamp: 2026-12-18T23:09:39Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 5 (0 BLOCKERs, 4 WARNINGs, 1 CONVENTION) plus NITs
**Fixed:** 2 | **Deferred:** 3 | **Asked (awaiting user):** 0

The branch was built and reviewed on top of #11215 (head 683b3958fe). After #11215 merged, it was rebased onto main
(046bd68c30). `git range-diff` shows both commits identical to the reviewed ones (76644c7695 became 01ae1fa5c5).

Between iterations 2 and 3, Sonya Blade raised a case on the card (kosmos#11248). It already came out right here. A
close variant did not: the middle post was not loaded, and the mark pointed at a post that is itself replaced. That
variant was fixed in 01ae1fa5c5 with its own test. Iteration 3 read the code after that fix.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (Claude Opus 5.5)
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] RoomsLogic.kt: a board mark naming a post the phone does not hold marked only its own row, not the rest of the family --> FIXED (folded into fd52860e5c)
- [CONVENTION] commit subject still read WIP --> FIXED (fd52860e5c)
- [NIT] a comment, and a list built in quadratic time --> both fixed

#### Iteration 2
**Reviewer model:** sonnet (Claude Sonnet 5.5)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] RoomsLogic.kt: the page's copy of a post loses `unanswered` --> DEFERRED: the room route sends that map with every page, so no copy goes without it.
- [WARNING] RoomsLogic.kt: a board mark that is not a later post from the same sender is dropped --> DEFERRED: that is the card's rule. Only the same sender's later post may mark a post.
- [WARNING] RoomsLogic.kt: a post number past the range of Long would be compared wrongly --> DEFERRED: theoretical. Room post numbers are nowhere near that range.
- [NIT] three small notes, left as they are

#### Iteration 3
**Reviewer model:** opus (Claude Opus 5.5)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Converged:** no new actionable findings.
- [NIT] RoomsLogic.kt: the KDoc could say the phone relies on the board's own write-time check when the corrected post is not held.
- [NIT] RoomsLogicTest.kt: no test goes through olderAfterRead all the way to what is drawn.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | RoomsLogic.kt (withReplaced) | BRANCH | A board mark for an unheld post marked only its own row | FIXED | fd52860e5c |
| 2 | 1 | CONVENTION | commit subject | BRANCH | WIP subject | FIXED | fd52860e5c |
| 3 | 2 | WARNING | RoomsLogic.kt (addOlder) | BRANCH | The page copy loses `unanswered` | DEFERRED | The route sends the map with every page |
| 4 | 2 | WARNING | RoomsLogic.kt (withReplaced) | BRANCH | A board mark that is not the same sender's later post is dropped | DEFERRED | The card's rule |
| 5 | 2 | WARNING | RoomsLogic.kt (postNumber) | BRANCH | An id past the range of Long | DEFERRED | Theoretical |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- A comment and a quadratic list (iteration 1, fixed).
- Three small notes (iteration 2).
- The KDoc could name the board's write-time check (iteration 3).
- There is no test through olderAfterRead to what is drawn (iteration 3).

### Strengths (across all iterations)
- The mark is worked out on every read from the posts held, never stored, so it can never outlive its correction.
- Another sender's `corrects` never marks a post, and the newest correction wins. Both are pinned by tests, as Liu Kang asked for each phone.
- Ten deliberate breaks of the rule (scratchpad script mark11248.sh) each turn a room test red.

### Validation
On 01ae1fa5c5 (main 046bd68c30 under it):
- Scoped pre-PR run, not the full suite: 66 test files and the gates, 525 tests, 524 passed, 0 failed. The subdir audit passed.
- Whole Android unit suite: 1109 tests, 1108 passed, 1 failed. The failure is `RoomsLogicTest.theDidNotReachWordsAreThePages`. It fails on main itself: #11340 added that test, and it looks for page wording that #11472 had already removed from web/index.html. This branch does not touch web/ or that test. Sub-Zero's fix (branch dayline-11317) is going through review.
