---
pre_challenge: true
method: challenge-loop
branch: relaylimits-11914
diff_hash: 2f5b2df0dadf27076562299ab0db8db7bf55cd109f5367c3c136b4e8df68d4fc
validation: passed
subdir_audit: passed
timestamp: 2026-12-28T00:42:39Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes. Iteration 3 returned NITs only.
**Total findings:** 1 BLOCKER and 4 WARNINGs, plus NITs.
**Fixed:** all | **Deferred:** 0 | **Asked (awaiting user):** 0

Rounds 1 to 3 reviewed the branch while it was stacked on relayfold-11910 (PR #11915). After #11915 merged (main ffcba496df), the four commits were rebased onto main with no conflicts, and a plan file was added. After the review, one commit lists the test seam _setRelayWaitMaxForTests in engine.reachable.test.js (aaf5f53acc, a test file only): the first validation run flagged it as an export reachable from nowhere. Base: origin/main ffcba496df. Final validation (tools/pre-pr.sh) on aaf5f53acc: 2195 tests, 0 failed, 2 skipped, 121 test files and the gates, PREPR_EXIT=0.

Each fix was checked by removing it in a scratch copy, seeing a test go red or time out, and restoring the file byte for byte:
- the claim age: 1 test red;
- the deadline carried across each ask again: 2 tests time out;
- the deadline started again on each ask: 2 tests time out;
- the refusal wording: 1 test red.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
- [WARNING] The 20 s cap was longer than the CLI's 15 s answer timeout, so in the case it existed for the sender never got a receipt --> FIXED (8e6667f059, 8 s)
- [WARNING] A timeout let every waiter through at once, past a newer healthy relay --> FIXED (8e6667f059; superseded in round 2)
- [NIT] The cap was per wait, not per send; nothing tested that other checks still run after the wait; the 29-minute control did not check its reason; stale comments and guide --> FIXED (8e6667f059)
- [NIT] A kept relay's claim age is measured at drain time --> NOT CHANGED (an outbox entry is delivered when the board opens; measuring then matches what the recipient has then)

#### Iteration 2
**Reviewer model:** opus
- [BLOCKER] chat.deliverAsync types one delivery at a time per pane, so a relay sent past a stalled mark was typed right after it, unchecked, and the CLI still timed out --> FIXED (d065ea3ebb: no stall rule; the wait is capped at 8 s in all, and then the relay is refused with words saying so)
- [WARNING] The mark's clock started when the relay joined the pane's line, not when typing started --> FIXED (d065ea3ebb, moot without the stall rule)
- [WARNING] The total wait had no limit across a second relay --> FIXED (d065ea3ebb, the deadline is carried across each ask again; test with four agents on their own panes)
- [NIT] An assertion that could not fail; comment and guide wording --> FIXED (d065ea3ebb)

#### Iteration 3
**Reviewer model:** sonnet
- [NIT] The refusal asked the sender to resend on something it cannot see --> FIXED (0a5de1a11a: "it goes only if theirs did not arrive")
- [NIT] The deadline test had a narrow timing margin --> FIXED (0a5de1a11a, limit 600 ms against 900 when started again)
- [NIT] Comments still described the old holder rule and overstated what the cap bounds --> FIXED (0a5de1a11a)
- [NIT] The working rules' "not sent if they have it" is now a rough summary --> NOT CHANGED (still true in the case that matters; a rules change means a new version)
