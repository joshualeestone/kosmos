---
pre_challenge: true
method: challenge-loop
branch: updatepolicy-2864
diff_hash: 7f6de6f9182e66efa69e672005b1a269e2665120f09f5a98dc9d90d4adaf99a3
validation: passed (focused)
subdir_audit: passed
timestamp: 2026-12-26T18:50:04Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the fleet's round cap (Splinter, 10-22, restated 10-26: past round 8 only an open
BLOCKER continues). Round 8 raised one WARNING and three NITs and no BLOCKER; all four were fixed in e08d66d5d2,
and the final validation below ran on that head. No round 9 reviewed those fixes.
**Total findings:** 26 (2 BLOCKERs, 11 WARNINGs, 0 CONVENTIONs, 13 NITs)
**Fixed:** 23 | **Deferred:** 3 | **Asked (awaiting user):** 0

validation: focused. 324 node test files (every test reading install/setup.sh, tools/build-kosmos-bundle.sh,
engine/update.js or the App Management hold, plus every top-level tools.*.test.js guard): 5504 tests, 5239 pass,
0 fail, 0 cancelled, 265 skipped. 37 tools/test-*.sh reading setup.sh, the signing lib or Info.plist: 36 rc 0,
tools/test-install-gate-control.sh rc 3 (its documented skip: no built dist/). Not run: tools/test-install.sh
(it launches the real launcher; not on this fleet Mac). No whole-suite local run; CI runs the suite.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] install.updatepolicy-2864.test.js:53 - Mac-only skips but not listed in tools/node-macos-only.txt (tools.node-platform-10135 red) --> FIXED (5ea222b3b7)
- [WARNING] install/setup.sh plist comment - "Nothing else is allowed" overstated; residual (any Node-signed node) not recorded --> FIXED (5ea222b3b7; card comment on #2864)
- [NIT] setup.sh comment - update_signer_ok link holds only on a release install --> FIXED (5ea222b3b7)
- [NIT] test - indexOf of the closing dicts could return -1 silently --> FIXED (5ea222b3b7)
- [NIT] plan - say which process macOS judges --> FIXED (5ea222b3b7)
- (found by the wider sweep in this iteration) [WARNING] setup.sh comment said "this Mac" (install.this-computer-1290) --> FIXED (5ea222b3b7)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] plan seen-when - macOS reads the key from the bundle being changed, so the delivering update gains nothing; the test would false-negative --> FIXED (e090026a74; correction on #2864)
- [NIT] setup.sh:1830, engine/update.js:865 - "can never be allowed" now only true for keyless bundles --> FIXED (e090026a74)
- [NIT] setup.sh - rationale shipped inside every user's plist --> FIXED (moved to a shell comment, e090026a74)
- [NIT] node-macos-only.txt - count is 2, 1 on a Mac with no install --> FIXED (e090026a74)
- [NIT] test - team === 'not' unreachable --> FIXED (e090026a74)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] residual follow-up should be its own card --> FIXED (filed #11865, 7496d9f4e9)
- [WARNING] build_app_bundle comment read as settled; others say unmeasured --> FIXED (7496d9f4e9)
- [NIT] rule stated as own developer only --> FIXED (7496d9f4e9)
- [NIT] floor literal 13.5 instead of tools/macos-floor --> FIXED (7496d9f4e9)
- [NIT] closing-dict indexOf brittle --> DEFERRED: the assertion names the cause and test 2 (plutil) checks structure

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [WARNING] the key may REPLACE the same-team default (Apple: "to change the default behavior"; its sample lists its own team), so our signed pkg would be refused on a marked Mac --> FIXED (policy also names 864QZ69GF2 for AllowPackages and com.chaoskosmos.kosmos, 6f6a2acaa9; mutant dropping AllowPackages fails)
- [NIT] no build-time codesign check of the shipped node --> DEFERRED: test 3 checks the installed node; the build fetches node by pinned version and sha

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] signing-identity.sh header claims one place and "updates unaffected" --> FIXED (d819e08806; hashed body unchanged)
- [NIT] bare deepEqual message after a team switch --> FIXED (d819e08806)
- [NIT] test 1 alone passes a key outside the top dict --> DEFERRED: test 2 covers it and the file is in the Mac-only list
- [NIT] per-install bundle is ad hoc signed --> FIXED (d819e08806)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] tools/test-cut-sign-preflight.sh refuses the team literal in setup.sh --> FIXED (line-scoped allowance with controls both ways, 35f4c9bdeb; leak mutant turns both sweeps red)
- [NIT] path wrapped mid-name --> FIXED (35f4c9bdeb)
- [NIT] paragraph not rewrapped --> FIXED (35f4c9bdeb)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (the two guard WARNINGs cite lines 35f4c9bdeb added)
- [WARNING] allowance accepted one team only, so the two-team release could not pass --> FIXED (9a1979064d, control added)
- [WARNING] retired-team allowance had no end --> FIXED (only while the lib still signs as that team, 9a1979064d)
- [WARNING] residual understated --> FIXED (9a1979064d)
- [NIT] naming our team may narrow other helpers --> FIXED (plan, 9a1979064d)
- [NIT] a notary-key-shaped value passes the allowance --> FIXED in effect: the test's deepEqual against the lib's team catches it (noted in the guard comment)
- [NIT] test 1's name overclaimed --> FIXED (9a1979064d)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the switch note rewritten in d819e08806)
- [WARNING] signing-identity.sh: "updates do not check the team" is false (update_signer_ok holds the requirement, team included); switch needs a relaxing release first --> FIXED (e08d66d5d2)
- [NIT] test comment named only Node's team --> FIXED (e08d66d5d2)
- [NIT] test header said exactly that signer --> FIXED (e08d66d5d2)
- [NIT] allowance skip not anchored to $REPO --> FIXED (exact path, grep -vxF, e08d66d5d2)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | install.updatepolicy-2864.test.js:53 | BRANCH | not in Mac-only list | FIXED | 5ea222b3b7 |
| 2 | 1 | WARNING | install/setup.sh plist comment | BRANCH | overstated scope | FIXED | 5ea222b3b7 |
| 3 | 1 | WARNING | install/setup.sh:5652 | BRANCH | "this Mac" wording | FIXED | 5ea222b3b7 |
| 4 | 2 | WARNING | .claude/plans/updatepolicy-2864.md | BRANCH | seen-when tests wrong update | FIXED | e090026a74 |
| 5 | 3 | WARNING | install/setup.sh:5655 | BRANCH | follow-up needs its own card | FIXED | #11865, 7496d9f4e9 |
| 6 | 3 | WARNING | install/setup.sh:5605 | BRANCH | settled-sounding comment | FIXED | 7496d9f4e9 |
| 7 | 4 | WARNING | install/setup.sh:5656 | BRANCH | key may replace same-team default | FIXED | 6f6a2acaa9 |
| 8 | 5 | WARNING | tools/lib/signing-identity.sh:1 | BRANCH | one-place and switch claims | FIXED | d819e08806 |
| 9 | 6 | BLOCKER | install/setup.sh:5663 | BRANCH | preflight guard refuses literal | FIXED | 35f4c9bdeb |
| 10 | 7 | WARNING | tools/test-cut-sign-preflight.sh:116 | SELF | one-team allowance | FIXED | 9a1979064d |
| 11 | 7 | WARNING | tools/test-cut-sign-preflight.sh:166 | SELF | endless retired allowance | FIXED | 9a1979064d |
| 12 | 7 | WARNING | install/setup.sh:5616 | BRANCH | residual understated | FIXED | 9a1979064d |
| 13 | 8 | WARNING | tools/lib/signing-identity.sh:27 | SELF | updater does check the team | FIXED | e08d66d5d2 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- 13 raised; 10 fixed, 3 deferred (listed per iteration above)

### Strengths (across all iterations)
- The test builds the sealed plist with the build's own awk and fills, so it reads the bytes a release ships (every round)
- The policy is the narrowest form Apple's key allows, and the residual and its follow-up (#11865) are stated (rounds 3 to 8)
- The guard allowance is line-scoped with controls both ways and a mutant that turns it red (rounds 7 and 8)
- signing-identity.sh's hashed body is byte-identical to main, so no pkg rebuild (rounds 5 to 8)
