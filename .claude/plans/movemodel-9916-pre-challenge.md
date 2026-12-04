---
pre_challenge: true
method: challenge-loop
branch: movemodel-9916
diff_hash: 6941edf3c6c83acae3ef8125fc6db70248ee830f6ab98d3da91d1a203807a9c4
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T19:28:39Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped after iteration 8 under Splinter's standing usage rule (2026-10-22, restated 2026-10-26 m510): "A review loop stops at 8 rounds unless a BLOCKER is still open. Past 8, WARNINGs go to a follow-up card, not another round." No BLOCKER was open after iteration 8. Its open WARNINGs are recorded on kosmos#9916, which stays open until the live check after merge.
**Total findings:** 45 (3 BLOCKERs, 24 WARNINGs, 1 CONVENTION, 17 NITs), one BLOCKER being 6j's synthetic finding
**Fixed:** 24 | **Deferred:** 21 (accepted by design or refuted by measurement, each with its reason in .claude/plans/movemodel-9916.md) | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] engine/create.js setProvider: setAccount after a provider switch would write in a model the person had just chosen not to name --> FIXED (carryModel: false; test in create.switch-claude-5091, red without it)
- [WARNING] engine/create.js: readModel with no session could read a -discord namesake --> FIXED (the launch key is passed)
- [WARNING] engine/create.js: a reading borrowed from an earlier session was carried --> FIXED (rejected)
- [WARNING] engine/create.test.js: no test ran the real reader --> FIXED (seeded-transcript test)
- [NIT] duplicated default reader --> FIXED
- [NIT] policy not checked --> FIXED in iteration 6

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the block placement)
- [WARNING] engine/create.js: the new block split setAccount from its JSDoc --> FIXED
- [WARNING] engine/create.js: a move onto the same account also writes the model --> DEFERRED: by design, it is the model the agent ran
- [WARNING] engine/create.test.js: the no-registry (worker-folder) path was untested --> FIXED (arm 3)
- [NIT] a [1m] id is not in the catalogue --> DEFERRED: safe, not carried
- [NIT] stale weakest premise in the plan --> FIXED

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above (plan premise, test comment)
- [WARNING] an agent already on a wrong default gets it pinned --> DEFERRED: measured, the three no-model jobs on this Mac all last ran Opus
- [WARNING] the plan's timing premise was false --> FIXED
- [WARNING] a put-back after a stopped bulk move keeps the carried model --> DEFERRED: the model it was running
- [NIT] a transcript reading decides a launch argument --> DEFERRED: the catalogue filter bounds it
- [NIT] a test comment claimed an ordering --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [WARNING] carryModel undocumented at setAccount --> FIXED
- [WARNING] transcript reading per move --> DEFERRED: bounded, only for jobs naming no model
- [NIT] other test files might read real data --> DEFERRED: measured, all sandboxed

#### Iteration 5
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] engine/team.newrole-4474.test.js: the opts-field guard failed on carryModel (run and seen red) --> FIXED
- [WARNING] comments claimed a namesake is never read, which holds only when the agent's session is registered --> FIXED (comments narrowed)
- [NIT] Proof section stale --> FIXED
- [NIT] I/O wording understated --> FIXED

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] the pin gives no sign --> DEFERRED: by design, the agent's card shows the job's model
- [WARNING] a last reply on the previous account is carried --> DEFERRED: the model the card restores
- [WARNING] a carried model was not policy-checked --> FIXED (policyAllows; test with an allowed control, red without the check)
- [NIT] dry run still reads; [NIT] shared test root; [NIT] opt-out default --> DEFERRED

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 1 of the above (Proof count)
- [WARNING] the destination account may not serve the model --> DEFERRED: measured, all six accounts run the full range
- [WARNING] the real reader may read the operator's CLAUDE_CONFIG_DIR --> DEFERRED: refuted by a probe with a control
- [WARNING] a [1m] suffix would be lost --> DEFERRED: measured, 0 suffixed rows in 400 transcripts, no account default
- [CONVENTION] plan Proof count --> FIXED
- [NIT] unused ageMs; [NIT] missing reader reset --> FIXED

#### Iteration 8 (whole branch, no plan file)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] account may not serve the model --> DEFERRED (iteration 7's measurement), on #9916
- [WARNING] the pin is permanent --> FIXED (the comment says so)
- [WARNING] synchronous read in the bulk loop, unmeasured on Windows --> DEFERRED: no Windows machine, on #9916
- [NIT] re-implemented earlierSession rule --> FIXED (status.splitModelReading; red when replaced)
- [NIT] arm 3 encoding --> FIXED (PRECONDITION)
- [NIT] switch test comment --> DEFERRED

#### 6j final validation
- [BLOCKER] final-validation: engine.reachable.test.js, setRunningModelReaderForTests unexcused --> FIXED (f20f5b25a), revalidated green (1184 pass, 0 fail)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/create.js setProvider | BRANCH | provider switch would pin a model | FIXED | e9caf2a0d |
| 2 | 5 | BLOCKER | engine/team.newrole-4474.test.js | BRANCH | opts guard red on carryModel | FIXED | b3dec5b07 |
| 3 | 6 | WARNING | engine/create.js carriedModel | BRANCH | no policy check | FIXED | 0da28e818 |
| 4 | 8 | NIT | engine/create.js reader | BRANCH | duplicated earlierSession rule | FIXED | 30c8ddc93 |
| 5 | 6j | BLOCKER | engine.reachable.test.js | BRANCH | seam unexcused | FIXED | f20f5b25a |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- Dry run still reads the transcript (iteration 6)
- Test arms share one sandbox root (iteration 6)
- carryModel is opt-out (iteration 6)
- Switch test comment depends on the seam (iteration 8)

### Strengths (across all iterations)
- The carry is additive and fails safe: a named model is never replaced, and a throw, a non-string, a synthetic, an off-catalogue or a policy-refused reading leaves the job as it was, with the move still made (iterations 5 to 8)
- Every guard was perturbed red and restored: carry, catalogue filter, session argument, earlierSession, carryModel: false, policy check, splitModelReading
- The real reader is tested through status.readModel with PRECONDITIONs on each arm (iterations 7, 8)
