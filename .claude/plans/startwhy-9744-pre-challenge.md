---
pre_challenge: true
method: challenge-loop
branch: startwhy-9744
diff_hash: 5fba86949e42c888973921df7dfb8b364508ab208056150204856bb53d36db31
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T00:32:18Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No (stopped at the 8-round cap after iteration 8; Splinter's standing rule, 2026-10-22, restated 2026-10-26: a review loop stops at 8 rounds unless a BLOCKER is open. No BLOCKER was raised in any round. Iteration 8's two WARNINGs were both fixed before this proof.)
**Total findings:** 23 (0 BLOCKERs, 16 WARNINGs, 2 CONVENTIONs, 5 NITs acted on; further NITs listed below)
**Fixed:** 18 | **Deferred:** 5 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (ITER_COMMITS empty)
- [WARNING] engine/create.js win32StartFailure - the raw Windows reason, which can carry a file error and its path, reached the person's sentence --> FIXED (285c19b97b): the sentence names only the act
- [WARNING] engine/create.js darwin arm - the Mac never kept launchctl's reason, so board.log said no reason --> FIXED (285c19b97b)
- [NIT] act repeated in the sentence; docblock silent on `at`; second-line assertion applied to every arm; 300-char cut --> FIXED (285c19b97b), the cut left as is

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/create.js - comment and plan implied paths stay off the API response while the step carried them --> FIXED (98479c6cb2)
- [WARNING] engine/create.js - the Mac launchctl line is new exposure --> FIXED (98479c6cb2), recorded as a decision in the plan
- [NIT] `said` vs `startWhy` meaning --> FIXED (98479c6cb2), a comment

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/create.js:7942 - the Mac capture worked only with a stub; real execFileSync THROWS --> FIXED (e68227019c), bootstrap call caught
- [WARNING] engine/create.js - the raw reason with paths reached the API response, which the relay can carry to another device --> FIXED (e68227019c), withoutPaths for the response; raw line kept for created.jsonl/board.log via startBecauseFull
- [WARNING] engine/create.js:7914 - a throw inside win32StartViaJob left no reason --> FIXED (e68227019c)
- [CONVENTION] plan - two false claims --> FIXED (e68227019c)
- [NIT] whitespace-only reason fallback --> FIXED (e68227019c), firstLine trims first

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/create.js withoutPaths - an unquoted path with a space ("Pat Smith") and UNC paths leaked --> FIXED (8b2e300c4e)
- [WARNING] engine/create.js - Linux sentence still unscrubbed --> DEFERRED in this round as pre-existing, then FIXED in iteration 5
- [NIT] rollback after a thrown start; board.log served? --> verified: rollBack's win32 arm removes the task; board.log is not served

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/create.js withoutPaths - unclosed quote, bracket, semicolon and apostrophe shapes leaked (reachable through the 200-char cut) --> FIXED (8bf06c4215)
- [WARNING] engine/create.js - Linux sentence unscrubbed beside a scrubbed startBecause --> FIXED (8bf06c4215), new Linux arm in create.linux-4918.test.js
- [WARNING] test - thrown Windows start never asserted the rollback --> FIXED (8bf06c4215)
- [NIT] typeof guard before delete --> FIXED (8bf06c4215)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 0 NITs (2 WARNINGs and 2 NITs were duplicates)
**Self-generated:** 1 of the above
**Duplicates of prior findings (confirmed resolved):** 3
- [WARNING] engine/create.js:8066 - reason order reads as a precedence --> FIXED (68e1de18e6), comment
- [WARNING] engine/create.js withoutPaths - relative paths not covered --> DEFERRED: out of scope (these acts name rooted paths), stated in plan (68e1de18e6)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/create.js withoutPaths - a bracket inside a path ("Program Files (x86)") leaked the tail --> FIXED (968c91dc44): third round to move this rule, so the decision moved: from a path start the rest of the line is cut
- [WARNING] engine/create.js withoutPaths - a rooted path with no drive ("\Users\jane") --> FIXED (968c91dc44)
- [NIT] "(starting it did not work)" repeats itself --> FIXED (968c91dc44)
- [NIT] born control checked after use --> FIXED (968c91dc44)
- [NIT] "/?" cut as a path; new board.log lines in Linux test output --> DEFERRED: accepted trade-off, stated in plan

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/create.js withoutPaths - an account name (DESKTOP-X\jane) and ~jane/ leaked --> FIXED (2ef8a75154)
- [WARNING] engine/create.js:7934 - the thrown-start catch should say the by-session end is skipped --> FIXED (2ef8a75154), comment
- [NIT] board.log local; fallback text; "/" cut --> duplicates, already resolved or deferred

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/create.js win32StartFailure | BRANCH | raw reason in the sentence | FIXED | 285c19b97b |
| 2 | 1 | WARNING | engine/create.js darwin arm | BRANCH | Mac reason not kept | FIXED | 285c19b97b |
| 3 | 2 | WARNING | engine/create.js helper comment | SELF | comment overstated where paths go | FIXED | 98479c6cb2 |
| 4 | 2 | WARNING | engine/create.js darwin arm | SELF | new Mac exposure undocumented | FIXED | 98479c6cb2 |
| 5 | 3 | WARNING | engine/create.js darwin arm | SELF | real runner throws | FIXED | e68227019c |
| 6 | 3 | WARNING | engine/create.js failed-start block | SELF | paths in the API response | FIXED | e68227019c |
| 7 | 3 | WARNING | engine/create.js win32 arm | BRANCH | thrown start gave no reason | FIXED | e68227019c |
| 8 | 3 | CONVENTION | .claude/plans/startwhy-9744.md | SELF | two false claims | FIXED | e68227019c |
| 9 | 4 | WARNING | engine/create.js withoutPaths | SELF | space in path, UNC | FIXED | 8b2e300c4e |
| 10 | 4 | WARNING | engine/create.js said | BRANCH | Linux sentence unscrubbed | FIXED | 8bf06c4215 |
| 11 | 5 | WARNING | engine/create.js withoutPaths | SELF | unclosed quote, bracket, semicolon | FIXED | 8bf06c4215 |
| 12 | 5 | WARNING | engine/create.win32-startwhy-9744.test.js | SELF | thrown start rollback unasserted | FIXED | 8bf06c4215 |
| 13 | 6 | WARNING | engine/create.js startWhy | SELF | order reads as precedence | FIXED | 68e1de18e6 |
| 14 | 6 | WARNING | engine/create.js withoutPaths | SELF | relative paths | DEFERRED | out of scope, stated in plan |
| 15 | 7 | WARNING | engine/create.js withoutPaths | SELF | bracket inside a path | FIXED | 968c91dc44 |
| 16 | 7 | WARNING | engine/create.js withoutPaths | SELF | rooted path with no drive | FIXED | 968c91dc44 |
| 17 | 8 | WARNING | engine/create.js withoutPaths | SELF | account name | FIXED | 2ef8a75154 |
| 18 | 8 | WARNING | engine/create.js win32 catch | SELF | by-session end skipped, undocumented | FIXED | 2ef8a75154 |
| 19 | 7 | NIT | engine/create.js withoutPaths | SELF | "/?" cut as a path | DEFERRED | accepted trade-off; full line kept locally |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] engine/create.js recordBirth - 300-character cut on startBecause (iteration 1), left as is
- [NIT] engine/create.js - new board.log line prints in Linux and Mac test output (iteration 7), noise only
- [NIT] engine/create.js:6183 - delete after recordBirth (iterations 4 and 6); recordBirth throws propagate, so the field cannot reach the response
- [NIT] engine/create.js darwin catch - empty-stderr e.message branch untested (iteration 5)
- [NIT] engine/create.js - "no reason was recorded" fallback wording (iteration 8)

### Strengths (across all iterations)
- `at` is additive: installJob, the other win32StartViaJob caller, reads only ok and because (iterations 2, 3, 7, 8)
- The response gets a scrubbed reason; created.jsonl and board.log keep the line as given; startBecauseFull never leaves createAgent (iterations 4, 5, 7)
- Test stubs throw the way execFileSync does; every guard has a mutant that turns the test red (iterations 3, 5, 7)
- A passing-start control proves a working create writes none of it (iterations 1 to 8)
- Validation passed after every iteration (1146 to 1148 node tests, pre-pr gates, subdir audit)

### After the loop: one test-only CI fix
The diff_hash above covers the code as reviewed. One commit came after it: 8cd3c9e51767a15b6ef6d24781572ee47b10b12a, test file only (engine/create.win32-startwhy-9744.test.js). CI's windows shard refused every create in that test before its start, because the name check asks tmux and a Windows runner has none. The test's create helper now stubs the roster, as remove.redisable-7409.test.js does. No product code changed. This was not a review round: the 8-round cap had already been reached.
