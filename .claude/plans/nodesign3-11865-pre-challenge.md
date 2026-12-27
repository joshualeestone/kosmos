---
pre_challenge: true
method: challenge-loop
branch: nodesign3-11865
diff_hash: 48db45c5a3ddc98075601695a353027b66fb724938f3551c245b52d726d35459
validation: passed
subdir_audit: passed
timestamp: 2026-12-27T19:33:15Z
iterations: 10
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 10
**Converged:** No. Stopped under the fleet's 8-round review cap (Splinter 2026-10-22, Josh told: past 8, continue only while a BLOCKER is open). Round 8 found a BLOCKER, so round 9 ran. Round 9 found no BLOCKER; its WARNINGs were fixed or stated as accepted consequences, and its NITs went to #11903. Not stopped by the user.
**Total findings:** about 45 (4 BLOCKERs, about 20 WARNINGs, 0 CONVENTIONs that stood, the rest NITs)
**Fixed:** all BLOCKERs and WARNINGs, except the round 9 consequences, which are recorded in the plan | **Deferred:** round 9 NITs to #11903 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 2 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/build-kosmos-bundle.sh - refusal messages unclear --> FIXED (b7a1cb8233)
- [WARNING] tools/build-kosmos-bundle.sh - a foreign identity was signed silently by default --> FIXED (a30db7ebfc, b7a1cb8233)
- [WARNING] tools.sign-node-11865.test.js - claim that every test build is ad-hoc was false --> FIXED (b7a1cb8233)
- [CONVENTION] two comment and plan items --> FIXED (b7a1cb8233)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 2 BLOCKERs, 1 WARNING, NITs
**Self-generated:** 0 of the above
- [BLOCKER] install/setup.sh node_ours_req - KOSMOS_SIGN_NODE_OURS=0 was a one-way door for installs on our node --> FIXED (c2c0f008b4, node_swap_team swaps both ways)
- [BLOCKER] tools/build-kosmos-bundle.sh - a SHA-1 identity silently built with Node's node --> FIXED (c2c0f008b4, later made a stop in a8930f6604)
- [WARNING] tools.sign-node-11865.test.js - default-identity arm untested --> FIXED (c2c0f008b4)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, NITs
**Self-generated:** 1 of the above
- [WARNING] install/setup.sh - stale comments after the swap --> FIXED (160f860f71)
- [WARNING] install/setup.sh - step 4 could drop the plist key without the literal --> FIXED (160f860f71, coupling test)
- [WARNING] .claude/plans - rollback text --> FIXED (160f860f71)
- [WARNING] tools.sign-node-11865.test.js - stubs hid the real library --> FIXED (160f860f71)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 2 WARNINGs, NITs
**Self-generated:** 1 of the above
- [BLOCKER] install.update-signer-6468.test.js - REAL arms assumed the installed node is Node's --> FIXED (679e06cd93)
- [WARNING] =0 printed nothing in the cut log --> FIXED (679e06cd93)
- [WARNING] rollback documentation --> FIXED (679e06cd93, removed in a8930f6604)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, NITs
**Self-generated:** 2 of the above
- [WARNING] tools/build-kosmos-bundle.sh - unrecognised identity should stop --> FIXED (a8930f6604)
- [WARNING] tools/release.sh, docs - rollback claim wrong (board offers only newer) --> FIXED (a8930f6604, lines deleted)
- [WARNING] install.update-signer-6468.test.js - unstable Node sample --> FIXED (a8930f6604)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, NITs
**Self-generated:** 1 of the above
- [WARNING] comments contradicted the stop --> FIXED (5cc8926017)
- [WARNING] =0 path had no swap-back check; step-1 message advised =0 --> FIXED (5cc8926017, node_swap_back_ok)
- [WARNING] tools/lib/cut-sign-preflight.sh - preflight let a hash through --> FIXED (5cc8926017, shared node_sign_auto)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] install/setup.sh:505 - widened acceptance not stated --> FIXED (5310ad58fe)
- [WARNING] install.update-signer-6468.test.js - no end-to-end =0 arm --> FIXED (5310ad58fe, REAL arm, runs once our node is installed)
- [NIT] preflight SHA-1 advice, bad switch values, drop list, unset-or-empty wording, NODE_SAMPLE at load --> FIXED (5310ad58fe)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 1 WARNING, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] native-app/node.entitlements - allow-jit alone refuses every native module not of our team --> FIXED (8104bd9d9f, disable-library-validation, measured both arms, test compiles a module)
- [WARNING] tools/lib/sign-node.sh:78 - node_swap_back_ok did not require update_signer_ok to call node_ours_req --> FIXED (8104bd9d9f)
- [NIT] test-install.sh comment wording --> FIXED (8104bd9d9f)

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] native-app/node.entitlements - DYLD_* variables dropped for our node and its children --> DEFERRED: accepted consequence, recorded in plan and PR
- [WARNING] tools/build-kosmos-bundle.sh:1100 - our team on a general interpreter reaches every app our team signs --> DEFERRED: accepted, our team signs Kosmos.app alone here (measured), recorded in plan and PR
- [WARNING] install.update-signer-6468.test.js:324 - full =0 arm failed instead of skipping without a sample --> FIXED (33c8e615e9)
- [CONVENTION] .claude/plans - checks 2 and 4 have no owner --> DEFERRED: the PR is held off main for exactly this
- [NIT] entitlement values not checked, preflight =1 with ad-hoc, lldb line --> DEFERRED to #11903

#### Iteration 10 (after the default-off reshape, Splinter 12-27 13:22)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** 3 of the above (wording left from the on-by-default shape)
- [WARNING] tools/build-kosmos-bundle.sh:1105 - the 0 arm named an unset switch as =0 --> FIXED (8aa839b59a)
- [WARNING] tools/test-cut-sign-preflight.sh:180 - stale comment and switch prefix from the removed recognition --> FIXED (8aa839b59a)
- [WARNING] install/setup.sh:524 - known gap understated for default-off --> FIXED (8aa839b59a)
- [NIT] header sentence, setup.sh parenthesis, plan merge gate --> FIXED (8aa839b59a); =1 cut provenance note --> #11903

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] tools/lib/sign-node.sh - entitlement keys checked, not their true values (iteration 9, #11903)
- [NIT] tools/lib/cut-sign-preflight.sh - =1 with an ad-hoc identity passes the preflight (iteration 9, #11903)
- [NIT] tools/lib/sign-node.sh - node_swap_back_ok is a text check (iteration 7, #11903)

### Strengths (across all iterations)
- With the switch unset, an unrecognised identity fails closed, in the preflight and the build through one function (iterations 7, 8, 9)
- The swap back accepts only what an install on Node's node already accepts, and a test ties the literal to the policy key (iterations 7, 9)
- Tests aimed at the exact arm under test, each with a control (iteration 9)
