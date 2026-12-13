---
pre_challenge: true
method: challenge-loop
branch: assignerwhy-10949
diff_hash: 8adc9c861cc2fe8586d450856284432d34228e7196b79f1a86c1a21ea0721ecf
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T01:17:30Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9
**Converged:** No. Stopped at the fleet's 8-round review cap (Splinter's standing rule: past 8 only for a BLOCKER). Round 8 found no blocker. Final validation then went red (the iPhone copy of the words), a BLOCKER, so one more round (9) reviewed that fix; its one WARNING was fixed and its NITs filed.
**Total findings:** 23 actionable (0 BLOCKERs from reviewers, 1 synthetic validation BLOCKER, 20 WARNINGs, 2 CONVENTIONs) plus NITs
**Fixed:** 18 | **Deferred to follow-up card #10956:** 5 | **Asked:** 0

Validation: final pre-pr PASSED at hash c6d4ef14d2f5 (661 test files, 0 failed, every gate). Subdir audit rc 0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] engine/assigner.js - swarm-off members counted as others --> FIXED (dff9c4fbec)
- [WARNING] engine/assigner.js - whyPicked sat between step's JSDoc and step --> FIXED (dff9c4fbec)
- [WARNING] server.js - keepBuilt used as the take-back signal --> FIXED, explicit takeBack flag (dff9c4fbec)
- [WARNING] engine/tasks.js - "No role set here" with no why --> FIXED, noRole only on explicit null (dff9c4fbec)
- [CONVENTION] engine/assignerwhy-10949.test.js - test title overclaimed --> FIXED (dff9c4fbec)

#### Iteration 2
**Reviewer model:** sonnet
**Self-generated:** 0
- [WARNING] server.js - take-back through the real givePart untested --> FIXED, server.assignerwhy-10949.test.js (d850e6f721)
- [WARNING] engine/taskactphrase.js - count wording overclaimed --> FIXED (d850e6f721)

#### Iteration 3
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] engine/taskactphrase.js - "free for N" is a lower bound --> FIXED, "at least" (b2a4048204)
- [WARNING] engine/assigner.js - tick and server lambdas untested --> FIXED, tested and pinned (b2a4048204)
- [WARNING] engine/taskactphrase.js - role read as a reason --> FIXED, note added (b2a4048204)
- [CONVENTION] .claude/plans/assignerwhy-10949.md - plan stale --> FIXED (e67c8bb997)

#### Iteration 4
**Reviewer model:** sonnet
**Self-generated:** 1 (the role note added in round 3)
- [WARNING] engine/taskactphrase.js - "(roles are not used to choose)" too broad, review-only roles do exclude --> FIXED, "(role words are not matched to the task)" (774d73d1fc)
- [WARNING] engine/assigner.js - others ignored whether a member could take THIS task --> FIXED, whoMayGet plus review-only skip (774d73d1fc)
- [NIT] tick JSDoc signature --> fixed (774d73d1fc)

#### Iteration 5
**Reviewer model:** opus
**Self-generated:** 2
- [WARNING] engine/taskactphrase.js - count wording claimed more than measured --> FIXED (8063f6b324)
- [WARNING] engine/taskactphrase.js - failover reasons attached to the source agent --> FIXED, source in its own sentence (8063f6b324)
- [WARNING] engine/assigner.js - moveWhy between step's JSDoc and step --> FIXED, countOthers flag (8063f6b324)
- [NIT] move fixtures carried others; snapshot note in comment --> fixed (8063f6b324)

#### Iteration 6
**Reviewer model:** sonnet
**Self-generated:** 1
- [WARNING] engine/taskactphrase.js - "no other member" reads as nobody free at all --> FIXED, "no other free member ... at the pick" (ac4ae8c32d)
- [WARNING] engine/assigner.js - count can include cap-held members --> DEFERRED to #10956 (wording "at the pick" holds; cheap fix filed)

#### Iteration 7
**Reviewer model:** opus
**Self-generated:** 1
- [WARNING] engine/assigner.js - members given work EARLIER in the pass were counted --> FIXED, filtered out, test [1, 0] (c9845cc803)
- [NIT] free time had no subject --> fixed, "Leo had been free" (c9845cc803)
- [NIT] engine/tasks.js assignerWhy comment stale --> fixed (c9845cc803)

#### Iteration 8
**Reviewer model:** sonnet
**Self-generated:** 0
- [WARNING] engine/assigner.js - cap-held members counted (upper bound) --> DEFERRED to #10956 (same as iteration 6)
- [WARNING] engine/tasks.js - takeBack/failover flags only givePart sets --> DEFERRED to #10956 (robustness, rows stay true)
- [NIT] plan test count 9 vs 10 --> fixed (cfb5b8ee46)
- [NIT] whyPicked comment wrap; move sentence names one cause --> filed on #10956

#### Final validation (after the cap)
- [BLOCKER] final-validation: ios.board-parity-7084 red (the iPhone's own copy of tkActPhrase still said "Leo put on a part"); browser-check gate red; tools.shell-shard-4317 red through the same gate --> FIXED, Swift port plus Browser-check trailer (b5528fa038); revalidated PASSED at a0783004fdc0

#### Iteration 9 (reviewing the BLOCKER fix)
**Reviewer model:** opus
**Self-generated:** 1 (the Swift whole() helper)
- [WARNING] ios/Kosmos/TaskPageLogic.swift - malformed-value parity unpinned --> FIXED, malformed EVENTS rows in engine/taskactphrase.test.js run by all three copies; both Swift checks perturbed red (6ebbb2e0c2)
- [NIT] Swift back/noRole bridged a JSON 1 to true --> fixed, isTrue (6ebbb2e0c2)
- [NIT] non-string from/who; count leaves out sub-IDLE_MS and asked members --> filed on #10956
- [NIT] O(ready x toAssign) filter per give --> not changed (fleet size)

### Perturbation controls (each restored clean)
record spread 3 red; runOnce why 1; isSwarmOff exclusion 1; takeBack 1; tick why 1; server lambda why 1; failover strip 1; whoMayGet narrowing 1; earlier-in-pass filter 1; Swift isTrue 1; Swift whole() bounds 1.

### Final Ledger (deferred)

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 6, 8 | WARNING | engine/assigner.js | BRANCH | count includes cap-held members | DEFERRED | #10956 |
| 2 | 8 | WARNING | engine/tasks.js | BRANCH | takeBack/failover flags only givePart sets | DEFERRED | #10956 |
| 3 | 8 | NIT | engine/taskactphrase.js | BRANCH | move sentence names one cause | DEFERRED | #10956 |
| 4 | 9 | NIT | ios/Kosmos/TaskPageLogic.swift | BRANCH | non-string from/who differ on the phone | DEFERRED | #10956 |
| 5 | 9 | NIT | engine/assigner.js | BRANCH | count leaves out sub-IDLE_MS and asked members | DEFERRED | #10956 |

### Outstanding questions
None.

### Strengths (across all iterations)
- The readiness first pass changes no step() behaviour; assigner.test.js 57/57, failover 36/36, role 8/8 unchanged.
- Values checked at the write and again at every phrase; a screen give records nothing.
- Every hop of the why is pinned: step, runOnce, tick, the server lambda, the real givePart including COULD_NOT.
- Board, CLI and iPhone words are compared row for row, malformed rows included.

### After the PR opened: CI finding (2026-12-13)

- [BLOCKER] server.agyhold-4588.test.js:267, server.sweeproster-7693.test.js:46 - two source pins quote the Assigner's give lambda word for word and did not carry its new `why` argument (CI suite node linux 2/3 and 3/3 red). pre-pr leaves server.js's tests to CI, so the local run never reached them --> FIXED (9cadb9fabe). All six server tests that call givePart pass locally; a sweep of every test for the removed server.js lines (fixed-string, with a positive control, and escaped-regex) found no other pin. Full validation re-run PASSED at 8adc9c861cc2; the proof hash above is for that diff.
