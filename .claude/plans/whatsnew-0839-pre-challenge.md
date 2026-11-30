---
pre_challenge: true
method: challenge-loop
branch: whatsnew-0839
diff_hash: 12013cf91daf6216c796888b5489961445649bc154ecaeb83d2595cf4c4100b6
validation: passed (Mortals)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-11-30T20:07:09Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes
**Fixed:** round 1's BLOCKER, three WARNINGs and two of three NITs. **Asked (awaiting user):** 0

Validation: full validation on Mortals at 600c3e04bd, rc 0, entry clean, hash 12013cf91daf equal on both sides; 32,458 node
tests, 0 failed. What's New tests by name: 86 pass, 0 fail.

**Departures from the skill:** reviewers were general-purpose subagents briefed blind, one at a time. The Self-generated line
was not measured.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [BLOCKER] Windows prod serves 0.8.38, the pool recorded 0.8.33 --> FIXED (600c3e04bd): built again
- [WARNING] the #8728 line was too broad (time-bounded routes) --> FIXED (600c3e04bd): "most actions", and the plan says which not
- [WARNING] the plan did not name relay #883 as a precondition --> FIXED (600c3e04bd); #883 is merged and deployed since (4a1627c85)
- [WARNING] the Windows sign-in title was unhedged --> FIXED (600c3e04bd)
- [NIT] no reason given for #9469's other half --> FIXED
- [NIT] #9485 and the lock-code words had no reason --> FIXED
- [NIT] "second-step code" could be plainer --> FIXED by the narrowed line ("second step")

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
- [NIT] the title "Sign in again shows the link" names a button elsewhere --> DEFERRED: the line says where (Settings)
- [NIT] the plan's connector condition is not enforced in the repo --> no change: the cut does not pin before it
