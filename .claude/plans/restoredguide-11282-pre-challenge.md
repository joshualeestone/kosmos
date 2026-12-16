---
pre_challenge: true
method: challenge-loop
branch: restoredguide-11282
diff_hash: 31e27a060e874bc25f0367de010b46935158c0c7949990420dbf707d0c2c06dc
validation: passed
subdir_audit: passed
timestamp: 2026-12-16T21:31:42Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total actionable findings:** 5: 4 fixed, 1 answered
**Deferred:** 0 | **Asked (awaiting user):** 0

Iterations 3 and 4 read the whole branch. Between them one line changed: the first nit of iteration 3, which narrows when the new code runs.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 NITs
- [WARNING] the old guide's files for the person would be out of sight and in no later backup --> FIXED (f2c23a39ee): they go to the new guide's Files
- [WARNING] the sweep asks for the startup job once more in a restored Kosmos with no guide yet --> answered: only until its guide is made
- [NIT] no test with both guide names; a comment read as more than is kept --> FIXED (f2c23a39ee)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 2 NITs
- [WARNING] engine/setup-assistant.js - a guide refused after the move and made later never got the files --> FIXED (b40d01a2ac), with a test
- [NIT] a damaged profile or a doubtful restore mark did not stop the move --> FIXED (b40d01a2ac), with tests
- [NIT] no retry for a short lock on Windows --> left: the next try moves it

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 3 NITs
- [NIT] an ordinary Kosmos also looked for old folders --> FIXED (eadaa5e545)
- [NIT] a file left because its name was taken can be carried by a later guide --> left: harmless
- [NIT] agents' folder on another disk: the folder cannot be moved --> left, in the plan: no guide, as today

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 1 NIT
- [NIT] no test covers the ordinary-Kosmos side of the last change --> left: without it, an ordinary Kosmos does one extra folder read

After iteration 4 one test file changed (b8a1f6d3b6): CI's Windows shard showed that the new tests had no stand-in for the Task Scheduler. No code a person runs changed.
