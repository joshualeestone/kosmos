---
pre_challenge: true
method: challenge-loop
branch: adminremovedwords-10103
diff_hash: 78d50577a0374a1614b62b7df49baf80c510002f9fe920a19321af8fa3b82be0
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T18:12:37Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2 (on this slice; the two branches under it have their own proofs)
**Converged:** Yes. Round 2 read the whole slice: no BLOCKER, no MAJOR, no MINOR, 3 NITs.
**Fixed:** 1 BLOCKER, 1 MAJOR, 2 MINORs, 2 NITs. **Deferred:** 0. **Asked (awaiting user):** 0

**Validation:** the helper's sequence passed at head 214f37901b (pre-pr: 592 test files and the gates; CI runs the rest). Its first run was RED on the browser-check gate (the page changed with no assertion); an assertion was added, not a waiver. docs/browser-checks/render-community-delete-4313.js then ran headless here and passed, the new row painted. The iPhone logic suite for this screen (ios/LogicTests/run-mine.sh) passed 91 of 91 by hand and fails with the comment's new words taken out; the other iPhone logic suites were not run, and no app build was made. The browser check was added after round 2 and no reviewer has read it.

**Not shown:** that the browser check fails on the page without the change (by reading only: that page paints "Taken down by a moderator", which the assertion rejects).

**Departures from the skill:** one general-purpose reviewer per round, briefed blind.

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 1 BLOCKER, 1 MAJOR, 2 MINORs, 2 NITs
- [BLOCKER] a test pins the comment row's keys and an always-present new key broke it --> FIXED (the key is emitted only when true)
- [MAJOR] a company post whose board row is gone still read "Taken down by a moderator" (the page tested the row's company flag) --> FIXED (the row carries removedByCompanyAdmin from the record; page and phone test that)
- [MINOR] no engine test asserted the row's mark --> FIXED (two assertions)
- [MINOR] no browser check paints a company removal --> FIXED after round 2 (the gate asked for it)
- [NIT] removed-then-deleted order unpinned --> FIXED (fixture record c21); [NIT] a straight apostrophe is required by the parity test --> kept

#### Iteration 2
**New findings:** 0 BLOCKERs, 0 MAJORs, 0 MINORs, 3 NITs
- [NIT] a commit message named a row key that no longer exists --> FIXED (one commit, true message)
- [NIT] a company row joins "In your company's own community" with the new words, as it joins every state --> in the plan
- [NIT] Swift continuation indent --> left
