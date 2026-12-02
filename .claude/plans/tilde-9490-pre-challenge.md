---
pre_challenge: true
method: challenge-loop
branch: tilde-9490
diff_hash: 68429dd73167f74fc7e13fb16a299e520df792bf79c6ea758619ce80ac2cf5e9
validation: passed
subdir_audit: passed
timestamp: 2026-11-30T21:42:59Z
iterations: 2
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** No (round 2 found 1 MAJOR, fixed with tests after it and not reviewed again)
**Total findings:** 0 BLOCKERs, 2 MAJORs (fixed), MINORs fixed or accepted; in .claude/plans/tilde-9490.md
**Asked (awaiting user):** 0

### Validation
- Full validation: passed on this Mac 15:42 CST 2026-11-30 (validate-requeue.sh, rc 0, audit rc 0, head a42830aabd, hash 528988dfa539; 32,437 node tests, 0 failed). Only this proof file changed after it.
- ios/LogicTests/room 1053/1053; it fails with main's reading, and without the 100-tilde limit. App typecheck (iOS 16 target) on this Mac's Swift 6.4; CI's 6.3.3 is the PR's.
- Fuzz against Apple's reading, 41,797 random messages it strikes nothing in: 0 differences (run before round 2's changes).
- subdir CLAUDE.md audit: passed.

### Per-Iteration Breakdown

#### Iteration 1
- [MAJOR] a private-use stand-in changed the emphasis beside a tilde: replaced by longer runs FIXED
- [MINOR] escaped neighbours, percent bytes, email autolinks, iOS 16 addresses FIXED (by the change of method)

#### Iteration 2
- [MAJOR] iOS reads tildes a hundred at a time, so a run of 101 can strike: such a message is left to iOS FIXED
- [MINOR] entity tildes FIXED; a lone tilde beside 101 in a row, and joins inside an empty link, ACCEPTED

### Squash and rebase onto 51e2bdd455 (12-02)
- Squashed (tree identical), then rebased onto main. Its first rebase, onto 40d8b114d5, conflicted with #9643 in ios/LogicTests/room/main.swift: both appended a test section at the same place, and both were kept, #9619's block first. The rebase onto 51e2bdd455 (with #9682) applied cleanly.
- Local run on head fa11e57ffa: ios/LogicTests/run.sh VERDICT PASS 2819/2819; ios/LogicTests/run-room.sh VERDICT PASS 1191/1191 (the tilde section and #9619's table cases both ran); web.tilde-9490.test.js 5/5; test:pre-pr 557 tests, 0 fail.
