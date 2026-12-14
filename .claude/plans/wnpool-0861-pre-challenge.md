---
pre_challenge: true
method: challenge-loop
branch: wnpool-0861
diff_hash: bd0de6901808ab6f8ad0c1805f88a64749251f1744e9040d1b6643ecab9dbd63
validation: passed
subdir_audit: passed
timestamp: 2026-12-14T08:48:42Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 9 (0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 8 NITs)
**Fixed:** 4 (the WARNING and three NITs on user-facing wording) | **Deferred:** 0 actionable | **Asked (awaiting user):** 0

Full validation (yarn test:pre-pr through validation-log, queued) on the converged head 7c567aea10: PASSED, 4936 tests, 4930 pass, 0 fail; tree guards 1997 pass, 0 fail. Validation hash bd0de6901808 matches this proof's diff_hash.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] release/whats-new-pool.json (Remove your main Claude account) - "and it stays removed" is stronger than #10961 (it comes back on a sign-in) --> FIXED (7483d071b9)
- [NIT] release/whats-new-pool.json (The phone apps) - first What's New line naming Android --> resolved by Splinter 02:39: name Android only if the Play listing is live; read live 12-14 02:42, recorded on #11086
- [NIT] release/whats-new-pool.json (notes) - all notes use the list icon; ranks fine --> no change

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] web/whats-new.json:6 - the pin line implied five pins from the menu; pjPinPost always pins kind status and a same-kind pin replaces the last (engine/roompins.js) --> FIXED (7c567aea10), verified in code
- [NIT] release/whats-new-pool.json (Remove your main Claude account) - "until you sign in again" is loose: a Claude session writing the sign-in back does not restore it --> FIXED (7c567aea10): "until you sign in to it again in Kosmos"
- [NIT] release/whats-new-pool.json (Rooms warn before the automatic pause) - the line shows only from half the limit --> FIXED (7c567aea10)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.
- [NIT] web/whats-new.json (highlight 3) - Show it, or a different account, also bring the row back --> no change: the plan records it; the line is true for the person's path
- [NIT] release/whats-new-pool.json (room warning note) - the count is per project --> no change: a room is a project's room
- [NIT] release/whats-new-pool.json - the 0.8.60 notesOnly item is stamped shipped and stays pending --> no change: that is the build tool's own rule (notesOnly items are never shown; shipped records where a note shipped)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 2 | WARNING | web/whats-new.json:6 | BRANCH | Pin line implied five pins from the menu | FIXED | 7c567aea10 |

### NITs (non-blocking, across all iterations)
- [NIT] account line "stays removed" (iteration 1) --> fixed
- [NIT] Android named for the first time (iteration 1) --> checked live, Splinter's condition met
- [NIT] notes all use the list icon (iteration 1)
- [NIT] account line "until you sign in again" (iteration 2) --> fixed
- [NIT] room warning shows from half the limit (iteration 2) --> fixed
- [NIT] Show it also restores the account (iteration 3)
- [NIT] room count is per project (iteration 3)
- [NIT] 0.8.60 note stamped shipped while pending (iteration 3)

### Strengths (across all iterations)
- Every cited PR is merged after the 0.8.60 freeze and in HEAD, checked by ancestry (iteration 2)
- The 0.8.60 promote is recorded by the build tool from what prod serves, with per-platform shipped stamps (iterations 2, 3)
- iPhone-only changes are kept out of the pool and listed apart in the plan (iterations 1, 3)
- whats-new-check passes, mac 4 and windows 4; no em dashes; no outside names (all iterations)
