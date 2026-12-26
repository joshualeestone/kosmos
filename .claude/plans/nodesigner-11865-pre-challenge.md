---
pre_challenge: true
method: challenge-loop
branch: nodesigner-11865
diff_hash: ae8957f289f7f1cd817f87709686b87b148c9f99059f163273f97376aaebd903
validation: passed
subdir_audit: passed
timestamp: 2026-12-26T18:49:11Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 6 actionable (0 BLOCKERs, 6 WARNINGs, 0 CONVENTIONs) and 13 NITs
**Fixed:** 4 | **Deferred:** 2 | **Asked (awaiting user):** 0

Final validation (6j): validation-log PASSED, stack typescript, hash ae8957f289f7 (test:pre-pr: 563 tests,
562 pass, 0 fail, 1 skipped, the signer file included; build). Subdir audit clean. Signer file 28 of 28 by hand,
none skipped (signed install here). tools/test-cut-sign-preflight.sh 46 of 46. Mutation controls, each caught:
team swapped to theirs (2 fail), helper arguments swapped (1 fail), second verify on the installed requirement
(1 fail), symlink guard removed from the second verify (1 fail).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop commit existed yet)
- [WARNING] install.update-signer-6468.test.js:285 - check() lifted update_signer_ok without node_ours_req, so the integration arm never reached the second requirement --> FIXED (3e45ab7245: helpers lifted, five stubbed plumbing arms)
- [WARNING] install/setup.sh:520 - KNOWN GAP: an interrupted swap with no installed Kosmos.app gives node no second requirement --> FIXED (3e45ab7245: note extended)
- [NIT] setup.sh:577 - team parsed from codesign -dv output carrying the install path (taken: both teams now from designated requirements, node_req_team)
- [NIT] test:279 - control message read backwards (taken)
- [NIT] setup.sh:562 - redundant symlink test (taken)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] setup.sh:522 - garbled KNOWN GAP sentence from the iteration 1 edit (taken, 9c604169c5)
- [NIT] setup.sh:562 - || chain easy to misread (taken: explicit if)
- [NIT] test:244 - NODE_REQ's Node team unlabelled (taken: comment)
Converged by 6d; the NITs were applied anyway, so a further round reviewed the changed bytes.

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] test:300-335 - no arm covers the symlink check on the second-requirement path --> FIXED (258ca12bfb: symlinked node arm with control; mutation caught)
- [WARNING] setup.sh:521 - KNOWN GAP understated: the interrupted-swap install refuses every such update until reinstalled --> FIXED (258ca12bfb: note says so)
- [NIT] setup.sh:508 - header said node is Node's team as if permanent (taken)
- [NIT] test:316 - checkStub lacked pipefail (taken)
- [NIT] test:317 - stub requirement in single quotes (taken: passed in the environment)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] setup.sh:577 - any cert of the app's team with identifier node accepted, App Store or Apple Development included --> DEFERRED: the kept requirement carries the Developer ID Application leaf marker (field 1.2.840.113635.100.6.1.13) and the Developer ID intermediate (6.2.6), so only a Developer ID Application leaf of our team satisfies it
- [WARNING] setup.sh:563 - the relaxation does not expire while the teams differ --> DEFERRED: by design for step 1; once node is ours the teams match and node_ours_req offers nothing
- [NIT] setup.sh:589 - trailing whitespace fails closed (safe direction, no change)
- [NIT] test:243 - REAL_TEAM regex could throw (not reachable: realSigned already requires TeamIdentifier)
- [NIT] setup.sh:521-524 - header comment long (left)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | install.update-signer-6468.test.js:285 | BRANCH | Integration arm never reached node_ours_req | FIXED | 3e45ab7245 |
| 2 | 1 | WARNING | install/setup.sh:520 | BRANCH | KNOWN GAP missing the no-app case | FIXED | 3e45ab7245 |
| 3 | 3 | WARNING | install.update-signer-6468.test.js:300 | BRANCH | No arm for the symlink check on the second verify | FIXED | 258ca12bfb |
| 4 | 3 | WARNING | install/setup.sh:521 | BRANCH | KNOWN GAP understated the outcome | FIXED | 258ca12bfb |
| 5 | 4 | WARNING | install/setup.sh:577 | BRANCH | Any cert of our team accepted | DEFERRED | Developer ID leaf marker kept in the requirement |
| 6 | 4 | WARNING | install/setup.sh:563 | BRANCH | Relaxation does not expire | DEFERRED | By design; inert once node is ours |

### NITs (non-blocking, across all iterations)
- Listed per iteration above; 9 taken, 4 left.

### Strengths (across all iterations)
- Narrow: only runtime/bin/node, only identifier node, only a requirement ending in its one team clause, only when teams differ; Node's Developer ID prefix kept, team swapped (all iterations)
- No Team ID spelled in setup.sh; the cut-sign preflight's one-place team guard holds (all iterations)
- Once node is ours it is held to ours alone with no later release (all iterations)
- Real controls: REAL INSTALL arms against our signed kosmos-tunnel and Node's node; stub arms prove the plumbing on any Mac (iterations 3, 4)
