---
pre_challenge: true
method: challenge-loop
branch: postgone-10103
diff_hash: 759c129e6f0429de8f47521f9f0a7bedf0425dc7f0d068bb1b112ae2f28e1cdb
validation: on the head rebased onto main e1f4b0efe2: the 79 test files that read the changed engine files (1,966 tests, 0 fail), web.mine-ios-parity-8959.test.js, ios/LogicTests/run-mine.sh 95 of 95, the five tree guards (38 tests), the browser-check surface gate clean. The whole suite runs in CI on the pull request.
subdir_audit: passed
timestamp: 2026-12-07T14:55:16Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes, at iteration 3 (after the rebase onto main, below). Round 2 read both commits fresh as one change: no BLOCKER, no MAJOR.
**Fixed:** 2 MINORs, 4 NITs. **Written down and left:** 5 MINORs. **Asked (awaiting user):** 0

**Departures from the skill:** one general-purpose reviewer per round, briefed blind. The branch is stacked on three local branches, so this hash covers all four against origin/main and WILL NOT match after the rebase: the proof is rewritten then, with the full validation. I removed the site worktree while round 2 was reading it; its one unchecked claim (the site cannot put a post back) I searched myself on community main, with a control.

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 0 BLOCKERs, 0 MAJORs, 3 MINORs, 5 NITs
- [MINOR] the daily count drops a comment whose post is gone, with no stated decision --> the decision is in the plan; not tested
- [MINOR] the stub's removal modes outlived a failed test --> FIXED (reset before each test)
- [MINOR] a phone app from before this change reads "In the community" --> written in the plan, as follow-up 1
- [NIT] two stale comments --> FIXED
- [NIT] the fixture rows carried a field the engine never sends --> FIXED
- [NIT] no parity row for a deleted comment whose post is gone --> FIXED (c25)
- [NIT] test names --> FIXED
- [NIT] admin and author in NOT_STATES --> left, accepted by both rounds

#### Iteration 2
**New findings:** 0 BLOCKERs, 0 MAJORs, 4 MINORs, 4 NITs
- [MINOR] a take-back recorded before the mark still goes out, and the row keeps the post's reason --> written in the plan and the code comment; left
- [MINOR] the person's Delete route has no guard of its own (a page loaded before the mark) --> written in the plan; left, as follow-up 1
- [MINOR] "the site cannot put a post back" was not checked by the reviewer --> checked by me on community main, in the plan
- [MINOR] the two comment-only states sit in the posts' word table --> tried moving them; the table test went red; left, in the plan
- [NIT] the both-lists test pins a defensive order the real site cannot produce --> left
- [NIT] one ambiguous sentence; an agent reads "its author" about its own post --> left
Found right: the final read, change and save is guarded against a record that changed during the asks; no reader words such a comment as removed by an admin; the status line reads as a sentence.

#### Iteration 3 (2026-12-07, after the rebase onto main, Opus, blind, read-only)

The branch was rebased onto main after #10109 (the first #10103 change) merged: its two commits were dropped and the
13 commits of follow-ups 1 to 3 replayed. Two conflicts, both in engine/communitysend-space-7541.test.js, in the fake
site's my-comments answer: main had moved it to the real row shape (newest first, at most 50, the post id, parent_id,
the time). Resolved by hand: main's row shape kept, with the branch's removed and post_removed lists and its filter.
The review read the resolution against both sides and the engine's readers of that answer.
Findings:
- No BLOCKER or WARNING. Nothing either side had was dropped; the branch's tests read only the ids under removed and
  post_removed and that comments is a list, so the new row shape cannot make them pass for the wrong reason.
  Mutations: without "removed", follow-up 1 and the both-lists test fail; without "post_removed", both follow-up 3
  tests fail.
- [NIT] no test pins that a removed or post-gone comment is kept out of "comments" (true before the rebase too).
  DEFERRED: the engine never reads "comments" for these ids; it would matter only for a take-back in flight.
- [NIT] main's sentence "a withdrawn POST's comments stay listed here" now sits beside mode.postRemoved, which does
  model a gone post. DEFERRED: true for the fake's own state, which is what it describes.

**Converged at iteration 3.**

Restamped 12-10 after a clean rebase onto main afa296c8ba: patch-id unchanged (2834ce2a83a4), range-diff shows every commit identical; focused tests 134/134 and web.* 4320 pass (5 skipped), surface gate rc 0.
