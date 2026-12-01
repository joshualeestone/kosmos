---
pre_challenge: true
method: challenge-loop
branch: restartsandbox-9559
diff_hash: 500cd33eef02b7bcbff980733d4d951ffb73d007ad6441333b0c50afc19d50ba
validation: focused (Splinter #9486 11-30 13:26): yarn test:pre-pr PASSED at 46c45347de (72 test files, 913 tests, 0 fail, and the gates); the restart test set 71/71; seven mutants red; CI runs the rest
subdir_audit: not run (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-01T05:19:00Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at round 8 by the standing usage rule (Splinter 10-22/10-26: stop at 8 rounds unless a BLOCKER is open). No BLOCKER was open at round 8; its one WARNING (an open premise) is written into the plan's Weakest premise with a measurement.
**Total findings:** 37 (1 BLOCKER, 14 WARNINGs, 0 CONVENTIONs, 22 NITs)
**Fixed:** 1 BLOCKER, 13 WARNINGs | **Deferred into the plan:** 1 WARNING (round 8) | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (default)
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop commit yet)
- [BLOCKER] engine/boardrestart.js — "sandboxed" read from process.env refuses every named world's normal board (#2628's mistake) --> FIXED (43029fd10b: read the pre-world env; superseded in round 3 by the board.pid design)
- [WARNING] engine/boardrestart.js — the sandbox sentence shown where the sandbox was not the reason --> FIXED (43029fd10b)
- [WARNING] engine/boardrestart-sandbox-9559.test.js — a real /bin/sh spawn would go red on Windows nightly --> FIXED (43029fd10b: recording spawner)
- [WARNING] engine/boardrestart-sandbox-9559.test.js — the real-lookup test could not go red --> FIXED (43029fd10b: setInstallProbeRoot seam)
- [NIT] engine/boardrestart.linux-4918.test.js — an arm passing only through an earlier test's seam --> resolved by the sentence fix
- [NIT] engine/boardrestart.js — half-sandbox qualifier in a comment --> taken
- [NIT] plan — which env sandbox.audit reads --> taken

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/boardrestart.js — an unreadable world marker drops every root, so a half-sandbox read as the person's --> FIXED (25360a8e65; superseded in round 3)
- [WARNING] engine/boardrestart-sandbox-9559.test.js — no canSelfRestart-level case for a sandbox on a named world or a bad marker --> FIXED (25360a8e65)
- [NIT] test header's Linux claim; [NIT] comment placement; [NIT] double lookup; [NIT] update.js residual needs an owner (carded #9560 in round 3)

#### Iteration 3
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/boardrestart.js — an install in a non-default KOSMOS_HOME sets the data roots itself and was wrongly refused --> FIXED (3adcdfc0fd: the guard now asks whether the CLI's home board.pid names this process; the env reading and the worlds.js export are dropped)
- [WARNING] engine/boardrestart-sandbox-9559.test.js — tests locked in the over-refusal --> FIXED (3adcdfc0fd: rewritten around board.pid, with a KOSMOS_HOME case)
- [WARNING] plan — update.installedRoot residual uncarded --> FIXED (carded #9560)
- [NIT] plan's caller list missing server.js:880 --> taken; [NIT] comment placement; [NIT] TDZ readability; [NIT] marker shape (moot after the redesign)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/boardrestart.js — nothing tied the KOSMOS_HOME read to the spawned CLI's --> FIXED (8261c507de: a comment at kosmosRestart, and a test reading the spawn env back)
- [WARNING] engine/boardrestart.js — "names another process" was false for a missing file --> FIXED (8261c507de)
- [NIT] comment placement --> taken; [NIT] injected-CLI branch untested --> taken; [NIT] pid reuse noted; [NIT] test cache handling (correct)

#### Iteration 5
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 (both plan prose this loop wrote: stale counts, and an own-job claim)
- [WARNING] plan — counts and mutants described an older file --> FIXED (442ee9b401: re-measured on the final file)
- [WARNING] plan — the own-job paths' safety rests on the pid check, not on the file's folder --> FIXED (442ee9b401: the folder claim deleted)
- [NIT] refusal sentence plainer --> taken; [NIT] stale-pid comment --> taken; [NIT] setInstalledCli(null) restores the default --> taken, with a test

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/boardrestart.js — a missing board.pid blamed on another board --> FIXED (84a86e13f0: its own sentence, NO_RECORD_NO_RESTART, with a test)
- [WARNING] engine/boardrestart.js — refusal wording awkward for a person --> FIXED (84a86e13f0)
- [NIT] stale-pid premise in the comment --> taken; [NIT] double read race (cosmetic); [NIT] useEnv restore scope

#### Iteration 7
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/boardrestart.js — an empty, garbage or dead pid reported as "your regular Kosmos" --> FIXED (f1f5877b73: a non-numeric board.pid is no record; the other-board sentence claims no live board)
- [NIT] plan implied the person reads the reason --> taken; [NIT] canSelfRestart docblock --> taken; [NIT] from-source test asserts neither constant --> taken; [NIT] double read (left)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/boardrestart.js:65 — every installed board's Restart now rests on board.pid naming the live board; not measured after a restart cycle --> DEFERRED into the plan (46c45347de): measured at 23:12 CST, board.pid 16974 = the live board started 17:03 today (after a real restart); other start shapes would refuse, which is safe
- [NIT] double read; [NIT] the reason is not shown on the page today; [NIT] injected-CLI test could assert both constants

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/boardrestart.js | BRANCH | named worlds read as sandboxes | FIXED | 43029fd10b, then 3adcdfc0fd |
| 2 | 1 | WARNING | engine/boardrestart.js | BRANCH | sandbox sentence where not the reason | FIXED | 43029fd10b |
| 3 | 1 | WARNING | engine/boardrestart-sandbox-9559.test.js | BRANCH | real spawn on Windows nightly | FIXED | 43029fd10b |
| 4 | 1 | WARNING | engine/boardrestart-sandbox-9559.test.js | BRANCH | real-lookup test could not go red | FIXED | 43029fd10b |
| 5 | 2 | WARNING | engine/boardrestart.js | BRANCH | unreadable marker | FIXED | 25360a8e65, then 3adcdfc0fd |
| 6 | 2 | WARNING | engine/boardrestart-sandbox-9559.test.js | BRANCH | no canSelfRestart-level world cases | FIXED | 25360a8e65 |
| 7 | 3 | WARNING | engine/boardrestart.js | BRANCH | non-default KOSMOS_HOME refused | FIXED | 3adcdfc0fd |
| 8 | 3 | WARNING | engine/boardrestart-sandbox-9559.test.js | BRANCH | tests locked in the over-refusal | FIXED | 3adcdfc0fd |
| 9 | 3 | WARNING | .claude/plans/restartsandbox-9559.md | BRANCH | update residual uncarded | FIXED | #9560 |
| 10 | 4 | WARNING | engine/boardrestart.js | BRANCH | KOSMOS_HOME read vs spawn | FIXED | 8261c507de |
| 11 | 4 | WARNING | engine/boardrestart.js | BRANCH | missing file called another process | FIXED | 8261c507de |
| 12 | 5 | WARNING | .claude/plans/restartsandbox-9559.md | SELF | stale counts | FIXED | 442ee9b401 |
| 13 | 5 | WARNING | .claude/plans/restartsandbox-9559.md | SELF | own-job folder claim | FIXED | 442ee9b401 (deleted) |
| 14 | 6 | WARNING | engine/boardrestart.js | BRANCH | missing file blamed on another board | FIXED | 84a86e13f0 |
| 15 | 6 | WARNING | engine/boardrestart.js | BRANCH | awkward refusal wording | FIXED | 84a86e13f0 |
| 16 | 7 | WARNING | engine/boardrestart.js | BRANCH | empty or garbage pid as another board | FIXED | f1f5877b73 |
| 17 | 8 | WARNING | engine/boardrestart.js:65 | BRANCH | board.pid premise unmeasured | DEFERRED | in the plan, measured 23:12 |

### Mutants (final file, each red, restored after)
Lookup ignores board.pid (6 of 10); KOSMOS_HOME ignored when reading (2); KOSMOS_HOME stripped from the spawn (1); injected-CLI check dropped (1); setInstalledCli(null) not restoring (1); one sentence for both refusals (1); non-numeric board.pid taken as a pid (1).

### NITs left (non-blocking)
- cliRefusal reads board.pid a second time (cosmetic race on the reason only) (iterations 2, 6, 7, 8)
- the refusal reason is not shown on the page today (server.js:880 reads only canRestart) (iterations 7, 8)
- the injected-CLI test could assert against both constants (iteration 8)

### Strengths (across all iterations)
- The guard asks the direct question (would this CLI stop THIS board?) rather than guessing "sandboxed" from the environment (iterations 3 to 8)
- Every refusal arm has a control that spawns the stand-in, so no refusal passes vacuously; nothing real is touched on any OS (iterations 1 to 8)
- The plan records each design that was wrong and why (iterations 3, 8)
