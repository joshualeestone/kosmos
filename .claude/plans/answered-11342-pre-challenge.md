---
pre_challenge: true
method: challenge-loop
branch: answered-11342
diff_hash: 896863df0561328e7a6381f0cd34e9e9039ee293c9d6bf104a3db8ee7c17cffc
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T09:43:23Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes. No BLOCKER and no WARNING in the one round, which read the whole branch.
**Fixed / accepted:** two nits fixed, one answered in the plan, two left with reasons there.

### Validation

The full suite passed (Mortals) at 570fb6e28 on main 78edd862e, diff hash 896863df0561. The run before it failed one timing test this branch does not touch (kosmos#11356).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus, blind, whole branch.
- [NIT] the time was kept under the name as the address spelled it --> FIXED: any letter case, with a test
- [NIT] no test said which time counts --> FIXED: a test, red when the end of the send is used, and at the same millisecond
- [NIT] Android draws no answer buttons yet --> answered in the plan: its open PR #11341 reads the same field
- [NIT] a question filed late with an older time loses its buttons --> left: it can be answered by typing
- [NIT] a question in already loaded earlier messages can keep them --> left: it needs 200 newer messages, none of them the person's
