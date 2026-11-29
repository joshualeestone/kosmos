---
pre_challenge: true
method: challenge-loop
branch: modelpin-9421
diff_hash: c668a5f995468f45608228d464b2db5a61dd4bd9c22130d62597ce487721db4b
validation: passed
subdir_audit: passed
timestamp: 2026-11-29T20:35:52Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped by the fleet's 8-round review rule after iteration 8 (one reviewer at a time, last round whole-branch). No BLOCKER is open. Round 5 returned NITs only. Round 8 returned no new findings: its two WARNINGs repeat decisions already recorded in rounds 2 and 6.
**Validation:** full local suite PASSED on head d0ed2363b4 (node: 32292 tests, 0 failing; shell shards green; validation-log hash c668a5f99546, the hash above).
**Total findings (BLOCKER/WARNING/CONVENTION):** 0 BLOCKERs, 12 WARNINGs, 1 CONVENTION. **Fixed:** 9 | **Deferred:** 4 | **Asked:** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 (the comment claiming parity with binPaths)
- [WARNING] engine/create.js — a model switch moved a WORKING agent on a person's Codex newer than the pin onto the older pin --> FIXED (moves only when the job's Codex reads older than the pin; newer/equal/unreadable controls) d2f479f42f
- [WARNING] engine/create.js — the comment claimed parity with binPaths, which takes resolveBin unconditionally --> FIXED (rewritten: stricter, on purpose) d2f479f42f

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/create.js — moves on any model switch, not only one to a refused model --> DEFERRED: the switch restarts anyway, and this is what a new agent gets (recorded in the plan)
- [WARNING] engine/create.js — a job naming the managed Codex by another spelling --> DEFERRED after measuring: the real legacyCodexVersion reads null on the managed path, so such a job is kept

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
**Self-generated:** 1 (the plan's stale test count)
- [WARNING] engine/create.js — a second copy of "the pin is ready" (the sweep's pinnedState) --> FIXED (one copy: codexRunnerForSwitch calls pinnedState; the absolute rule moved into it) 6b035d28c0
- [CONVENTION] .claude/plans/modelpin-9421.md — test count stale --> FIXED 6b035d28c0

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/runnerrestart.js — the absolute rule in pinnedState changes the sweep, and no sweep row pinned it --> FIXED (row + control in runnerrestart-9374.test.js) cab8335667

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 (a false comment of mine, deleted)
- [NIT] engine/create.js — "ready means not stale, so it is the pin's" was false (a newer tree also counts) --> deleted 229bcba053

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/create.js — a pin present but broken in a way pinnedState cannot see --> DEFERRED: accepted residual; a new agent takes the same pin, and the install proves itself before the swap
- [WARNING] engine/runnerrestart.js — the absolute rule turns the sweep off for a relative AGENT_WORKFORCE_RUNNERS_DIR --> DEFERRED after measuring: managedRoot returns the env value as given, so pointing a job at it would run the wrong program; refusing is right

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] engine/create.js — the version was read off a relative job path --> FIXED (absolute guard; a row asserts no version read is asked; mutant red) 7024ae2863
- [WARNING] engine/create.modelpin-9421.test.js — no row for the provider-switch route's state --> FIXED (a job just pointed at a stale managed Codex keeps it) 7024ae2863

#### Iteration 8 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs (2 repeats of rounds 2 and 6), 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [NIT] engine/create.js — "(review N)" tags in code comments (taken: they live in the plan) d0ed2363b4

### Outstanding questions (ASKED)
- none

### Mutants run (each red)
keep job.claude (the bug), move regardless of version, unreadable moves, no stale check, no installing check, no win32 guard, no managed check, no absolute check, no runner check, pinnedState drops absolute, pinnedState drops stale, no relative-job guard.

### Strengths
- Every unsure case keeps the job's own path; the worst outcome is the old behaviour, never a wrong move.
- One shared test of "the pin is ready" for the switch and the restart sweep.
- Tests read back a real launch job; stubs throw on a wrong key; the end-to-end rows use the real version read.
