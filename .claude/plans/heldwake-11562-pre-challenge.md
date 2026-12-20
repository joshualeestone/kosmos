---
pre_challenge: true
method: challenge-loop
branch: heldwake-11562
diff_hash: 2658e43f49fb5de3bdd1bcda0bfe8f33a05f0b93dd91cb944709020e6d60d8b4
validation: passed (targeted, after the rebase onto main 26080d9c58: 1354 pass / 0 fail / 13 skipped across the 63 test files naming task wakes, nudges or holds; a mutation dropping the mark sentence from the joined line turned 9 of 10 red, restored with a hash check; full kosmos suites run only in CI)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-20T09:50:28Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 18 (0 BLOCKERs, 8 WARNINGs, 0 CONVENTIONs, 10 NITs)
**Fixed:** 6 | **Deferred:** 2 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/taskwake.js:608 - the person's own hold still kept the wake back, unlike duepasttell's rule (a hold stops handing work out, not the holder learning a fact) --> FIXED (b25a9dc12f): every hold is told; the person's hold says ask them, an agent's hold names kosmos task unhold
- [NIT] engine/taskwake.js:620 - held: 'person' | true differs from duepasttell's booleans --> taken in b25a9dc12f (held, forPerson, byPerson)
- [NIT] engine/taskwake.js:632 - the held line did not name how to act --> taken in b25a9dc12f (names kosmos task unhold)
- [NIT] engine/taskwake-8669.test.js:380 - other person-hold shapes not pinned --> the new test covers the person's hold by screen

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] install/kosmos:9813 - task hold's confirmation still said Kosmos will not nudge anyone, untrue for a wake --> FIXED (cdf6aa6a4c): both CLIs add a wake sentence, pinned on Mac and Windows (mutation: 2 red)
- [NIT] engine/taskwake-8669.test.js:364 - test title still listed a held task --> taken in cdf6aa6a4c
- [NIT] engine/taskwake.js header - no line about holds --> taken in cdf6aa6a4c
- [NIT] engine/taskwake.js:633 - a hold with an until condition gets the generic line --> left: correct, unhold never needs the condition

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:19704 and ios/Kosmos/TaskPageLogic.swift:292-296 - the screen and iPhone hold lines disagreed with the CLI; "nudge anyone" means the Prompter nudging agents, so iteration 2's reason for leaving them was wrong --> FIXED (5f754aee45): all five web lines, three iPhone lines and both CLIs say "A wake set on it still tells its agent."; pinned by the browser check, the iOS taskpage test (mutation: FAIL 1 of 1372) and the CLI tests
- [NIT] install/kosmos:9813 - "reaches its holder" not exact when nobody holds the task --> taken in 5f754aee45 ("tells its agent")
- [NIT] engine/taskwake.js:622 - item field held beside sweep's act: 'held' --> left: nothing reads .held from results, and duepasttell uses the same name

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html:82314 - the Tasks screen's "On hold" group hint has no wake sentence --> DEFERRED: that group also lists tasks held only by a paused project, whose wakes are not told, so the sentence would be false there (recorded in the plan)
- [WARNING] web/index.html:19704 - the hint before a task is held carries the wake sentence --> DEFERRED: it opens "While a task is on hold", which scopes it (recorded in the plan)
- [WARNING] engine/taskwake.js:610 - no test that a held task in a paused project stays silent --> FIXED (973297bd3e)
- [NIT] plan iteration 2 quoted a superseded string --> taken in 973297bd3e
- [NIT] wording-rule check passed --> no action
- [NIT] no case for a held task nobody holds --> taken in 973297bd3e (tells the agent that set the wake); mutation: 3 red

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

#### Iteration 6 (after the rebase)
**Reviewer model:** sonnet
**Why:** the branch no longer rebased on main after kosmos#11569 landed in the same functions of engine/taskwake.js. It was reapplied as one commit (d1a663c4f8) with the conflict resolved to keep both: each owed() item carries the hold fields and the non-enumerable task, and the line says the mark, then the hold or Pick it up now. A test for the two together was added (engine/taskwake-built-11569.test.js).
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
- [NIT] engine/taskwake.js:671 - a comment could say why the person's hold gives no unhold command (only the person can lift it)
- [NIT] engine/taskwake-8669.test.js - no assertion for a hold the person set that is also for the person (byPerson wins, as on the screen)
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/taskwake.js:608 | BRANCH | person's hold kept the wake back | FIXED | b25a9dc12f |
| 2 | 2 | WARNING | install/kosmos:9813 | BRANCH | hold confirmation untrue for a wake | FIXED | cdf6aa6a4c |
| 3 | 3 | WARNING | web/index.html:19704 | BRANCH | screen and iPhone hold lines disagreed with the CLI | FIXED | 5f754aee45 |
| 4 | 4 | WARNING | web/index.html:82314 | BRANCH | Tasks screen group hint lacks the wake sentence | DEFERRED | group includes paused-project rows |
| 5 | 4 | WARNING | web/index.html:19704 | SELF | unheld hint carries the sentence | DEFERRED | scoped by "While a task is on hold" |
| 6 | 4 | WARNING | engine/taskwake.js:610 | BRANCH | paused held task not pinned | FIXED | 973297bd3e |

### NITs (non-blocking, across all iterations)
- [NIT] engine/taskwake-8669.test.js:512 - the #11562 test does not run a second sweep to prove "once" for held tasks; the older #8669 test proves it generally (iteration 5)
- [NIT] "A wake set on it still tells its agent" is broader than the code when the person set the wake and nobody holds the task, or every holder is switched off; the wake row already says nobody to tell (iteration 5)
- [NIT] engine/taskwake.js:633 - an until condition gets the generic line (iteration 2)
- [NIT] engine/taskwake.js:622 - held beside act: 'held' in sweep results (iteration 3)

### Strengths (across all iterations)
- One skip removed from owed(); liveTask kept, so paused and archived projects stay silent (iterations 1-5)
- Each hold shape's advice can be followed: the person's hold says ask them (an agent unhold is refused), an agent's holds name kosmos task unhold (iterations 2-3)
- Tests carry controls on the stored hold shape and survive mutation (iterations 1, 3, 4)
- The sentence changed identically on web, iPhone and both CLIs, each pinned (iterations 4-5)
