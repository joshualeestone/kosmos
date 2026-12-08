---
pre_challenge: true
method: challenge-loop
branch: reverify-10502
diff_hash: b66a662f23c11433c6f790f110acbe456d859057f300d3554085cf88a6279dfe
validation: affected suites passed locally (federation, fedmembers, familypolicy, remotestepup, api-routes, engine.reachable: 546 then 97 of 97); the full suite runs in CI on the PR
subdir_audit: passed
timestamp: 2026-12-08T16:18:02Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes (iteration 2, a whole-branch round by a fresh reviewer: no BLOCKER; its one WARNING fixed)
**Total findings:** 3 WARNINGs, 8 NITs, 0 BLOCKERs
**Fixed:** 2 WARNINGs and 5 NITs | **Routed:** 1 WARNING to the coordinator's owner | **Declined with reason:** 3 NITs | **Asked (awaiting user):** 0

#### Iteration 1 (blind, opus)
- [WARNING] a guest's other computer (same account) could take the returned edge too: this board cannot see it. ROUTED to Baron, who owns the coordinator side of #10502: the hand-back is now bound to the redeeming computer (redeemed_by_mac_id), and another computer or a web session gets "already used".
- [WARNING] the Join check's comment and test claimed two windows could hold two verifies; the snapshot map is keyed by edge, so they cannot. FIXED: both now say defence in depth (a record verify could not read and the join can).
- [NIT] a link left behind by a removed project gives a false refusal. FIXED in round 2 (raised again there as a WARNING).
- [NIT] the refusal does not name the project. DECLINED: the page already maps already_joined, and naming a local project in a coordinator-driven refusal is a wording change for its own card.
- [NIT] trailing whitespace and the export line; the test's stand-in project left in the store; the #4649 fixture unasserted. FIXED (the export line in round 2: round 1's replace did not match).
- Reviewer verified: the fail-open choice is sound (a join after an unreadable verify throws at recordLink and removes the project it made); the #4649 fixture edit is honest (it relied on the duplicate this stops).

#### Iteration 2 (blind, sonnet, the whole branch)
- [WARNING] memberEdgeHere counted a member link whose project is gone. FIXED: the route passes projects.get, so only a live project counts; new test, red with the check removed.
- [NIT] export formatting. FIXED.
- [NIT] the refusal does not name the project. DECLINED as above.
- [NIT] no test that the Join check fails open on an unreadable record. DECLINED: it is the same function and catch as verify's, which is tested; round 1 traced the join path end to end.
- [NIT] the link-shape doc does not say edge_id is a key. DECLINED: the new function's own comment says it.

#### Checks run by the author
- Mutations: the verify check removed reds both verify tests; the Join check removed reds its test; the project predicate removed reds the left-behind-link test.
- 546 of 546 across every federation-related suite, then 97 of 97 after round 2; node --check server.js.
