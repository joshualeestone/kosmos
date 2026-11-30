---
pre_challenge: true
method: challenge-loop
branch: tilde-9490
diff_hash: 528988dfa5397810cb830995dbb9ec8bbfac46e815ceaf162a4c117ddfe30013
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
