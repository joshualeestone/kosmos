---
pre_challenge: true
method: challenge-loop
branch: linuxfive-10142
diff_hash: 6865881a788452d2c29093787e14fa49c59ebadde7bba73aa1bffbe4eb28d157
validation: passed (the repo's pre-PR set on e21cfd3e80: 103 test files and the gates, 1,327 tests, 0 fail; the five files green on a Mac and on hosted ubuntu, run 47590747353)
subdir_audit: passed
timestamp: 2026-12-06T01:42:01Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes, at iteration 3 (its one WARNING is a duplicate of iteration 2's, deferred; four NITs).
**Total findings:** 15 (0 BLOCKERs, 3 WARNINGs of which 1 is a duplicate, 0 CONVENTIONs, 12 NITs)
**Fixed:** 6 | **Deferred:** 1 | **Asked (awaiting user):** 0

This branch is stacked on nodelinux-10135 (pull request #10163). Each reviewer read this branch's own diff
(origin/nodelinux-10135...HEAD) with no knowledge of earlier rounds. The diff hash above is against origin/main, as
the gate computes it, so it also covers the branch below.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/updating-988.test.js:513: clearInstallMarker would throw on a null path if called before the installed root is set --> FIXED (765f0ea03c)
- [NIT] engine/updating-988.test.js:524: the fixture's assert names the exit handler
- [NIT] engine/manipcheck-5683.test.js:1611: the gap between birth and turn-on is below a coarse disk's step --> widened and said (4fc3703dfa)
- [NIT] tools/site-deploy-kick.sh:96: the shape check changes nothing on a Mac

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (the placement of the fixture's assert, added in this branch before the loop's fixes; a code point, fixed)
- [WARNING] server.update-pause-6620.test.js:66: off the list, this file runs on a split pull request only on ubuntu with the Linux service check stood in for, so its Mac path is covered only by main's full Mac run --> DEFERRED: that is the split's design (kosmos#10135) and holds for every file off the list; said in the plan and the pull request
- [NIT] engine/startplugins-5774.test.js:442: a stale comment --> FIXED (4fc3703dfa)
- [NIT] engine/startplugins-5774.test.js:21: a stale comment --> FIXED (4fc3703dfa)
- [NIT] engine/updating-988.test.js:524: the assert ran before the fixture's resets --> FIXED (4fc3703dfa)
- [NIT] tools/node-macos-only.txt:177: out of alphabetical order --> FIXED (4fc3703dfa)
- [NIT] engine/manipcheck-5683.test.js:1611: the gap, and what each platform relies on --> FIXED (4fc3703dfa)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (the update-pause coverage point, iteration 2, deferred)
- [NIT] tools/node-macos-only.txt:181: where the entry sits among its neighbours
- [NIT] tools/site-deploy-kick.sh:96: the comment gives the Linux reason only
- [NIT] engine/manipcheck-5683.test.js:1614: the gap (iterations 1 and 2)
- [NIT] engine/updating-988.test.js:512: other tests that begin an install by another path could meet a stale marker; the new assert makes that loud
**Converged**: no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/updating-988.test.js:513 | BRANCH | null path in the marker clear | FIXED | 765f0ea03c |
| 2 | 2 | WARNING | server.update-pause-6620.test.js:66 | BRANCH | Mac path uncovered on a split pull request | DEFERRED | the split's design; said in the pull request |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] engine/updating-988.test.js:524: the fixture's assert names the exit handler
- [NIT] tools/site-deploy-kick.sh:96: the comment gives the Linux reason only
- [NIT] engine/manipcheck-5683.test.js:1614: a 50 ms gap depends on the disk's birth-time step

### Strengths (across all iterations)
- The deploy kick is fixed in the script, not hidden in the test
- Each test now writes what the arm under test reads, on every host
- The fixture that hid a refused install now fails loudly
- The file that still skips a test on ubuntu stays listed

Rebased onto main after #10163 merged; the hash is retaken and the four changed test files were run again (149 pass).
