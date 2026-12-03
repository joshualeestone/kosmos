---
pre_challenge: true
method: challenge-loop
branch: sandboxroot-9764
diff_hash: e80728deee47e3d424aa1141ff9954d2648c9f9ccdda27555f421f3baa28cc50
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T04:10:48Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (sonnet and opus alternating; rounds 4 to 8 whole-branch)
**Converged:** No. Stopped at Splinter's standing rule for this fleet: at most 8 review rounds unless a BLOCKER is open, the last read whole-branch. No BLOCKER is open: the one BLOCKER (round 2) is fixed. Round 8's two WARNINGs were fixed after the last read and were not reviewed again.
**Total findings:** 63 (1 BLOCKER, 21 WARNINGs, 3 CONVENTIONs, 38 NITs)
**Fixed:** 41 | **Deferred:** 22 (named in the plan, .claude/plans/sandboxroot-9764.md) | **Asked (awaiting user):** 0

Validation: tools/pre-pr.sh through the machine queue, pre_pr_rc 0 on 713dc24c1c (111 test files and the gates; CI runs the rest). The first run was red on the anchor's export pin (win32swap.test.js), updated in 713dc24c1c. Touched and neighbouring files: 238 of 239 pass, 1 skipped (pre-existing). Perturbation: removing preWorldEnv from sandboxDataRoot was KILLED by the world test.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] server.js prune - existsSync reads an offline drive as gone --> FIXED
- [WARNING] engine/win32job.js taskExec - a trailing backslash escapes the closing quote --> FIXED (lineDataRoot)
- [WARNING] a person's own AGENT_WORKFORCE_DATA now reaches agents --> NAMED in the plan
- [NIT] engine/win32anchor.js - a directory named like the file breaks the product anchor --> FIXED

#### Iteration 2
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 1 CONVENTION, 4 NITs
- [BLOCKER] engine/win32sessions.js existsByFolder - workerDir falls back to a default folder when a connected agent's share hiccups, dropping a live row --> FIXED (judge by profile or default folder)
- [WARNING] engine/win32sessions.js pruneMissing - disk reads under the record lock --> FIXED (judge outside, recheck under lock)
- [WARNING] engine/win32anchor.js - PROJECTS and WORKERS did not ride --> FIXED (sandbox-roots.json)
- [WARNING] server.js - prune wiring untested --> FIXED (boardExists, tested)
- [CONVENTION] engine/win32sessions.js - stat of a share folder (#7232) --> FIXED
- [NIT] a drive-less path accepted --> FIXED

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] engine/win32anchor.js BOOT_JS - Windows arm of the path rule untested --> FIXED (shared WIN_FULL_PATH, tested)
- [WARNING] engine/win32anchor.js BOOT_JS - a null roots file fails open --> FIXED
- [WARNING] engine/win32sessions.js - a missing profiles folder reads as no profile --> FIXED

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 6 NITs
- [WARNING] engine/win32anchor.js ROOTS_KEYS - HOME not carried --> FIXED
- [WARNING] engine/win32job.world-1704.test.js - world exclusion unpinned on the line --> FIXED (perturbation killed)
- [WARNING] engine/win32anchor.test.js - world exclusion unpinned on the anchor --> FIXED
- [WARNING] engine/win32sessions.js - one stat per row on a dead share --> FIXED
- [CONVENTION] engine/win32job.js - comment on the wrong function --> FIXED

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] engine/win32anchor.js ensureAnchored - shim written before the roots file --> FIXED
- [WARNING] HOME now reaches sandbox agents --> NAMED (Not tested here)
- [WARNING] argument eight alone carries only DATA --> NAMED

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 5 NITs
- [WARNING] engine/win32sessions.js - the removed arm reaches only rows a failed stop left --> FIXED (arm removed)
- [WARNING] plan premise 3 understated a false gone --> FIXED
- [WARNING] tasks registered before this ship stay on the real store --> FIXED (refreshSandboxRoots at board start)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] engine/win32anchor.js refreshSandboxRoots - an old shim never reads the file --> FIXED (replaced)
- [WARNING] a leftover file in a real anchor --> FIXED (removed at start)
- [WARNING] server.js - refresh failure invisible --> FIXED (logged)

#### Iteration 8 (final whole-branch read)
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] engine/win32anchor.js refreshSandboxRoots - a HOME-only sandbox could remove a person's file --> FIXED after the read
- [WARNING] engine/win32anchor.js refreshSandboxRoots - shim replaced without the updater and downgrade rules --> FIXED after the read (tested with a control)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 2 | BLOCKER | engine/win32sessions.js | BRANCH | prune could drop a live connected agent's row | FIXED | review 2 commit |
| 2 | 1 | WARNING | server.js | BRANCH | existsSync reads offline as gone | FIXED | review 1 commit |
| 3 | 1 | WARNING | engine/win32job.js | BRANCH | trailing backslash in quotes | FIXED | review 1 commit |
| 4 | 2 | WARNING | engine/win32sessions.js | BRANCH | disk reads under lock | FIXED | review 2 commit |
| 5 | 3 | WARNING | engine/win32anchor.js | BRANCH | null roots file fails open | FIXED | review 3 commit |
| 6 | 6 | WARNING | engine/win32sessions.js | BRANCH | removed arm drops failed-stop rows | FIXED | review 6 commit |
| 7 | 6 | WARNING | engine/win32anchor.js | BRANCH | pre-ship tasks stay on real store | FIXED | review 6 and 7 commits |
| 8 | 8 | WARNING | engine/win32anchor.js | BRANCH | HOME-only sandbox removes person's file | FIXED | review 8 commit |
| 9 | 8 | WARNING | engine/win32anchor.js | BRANCH | refresh skipped downgrade rule | FIXED | review 8 commit |
| 10 | 5 | WARNING | engine/win32anchor.js | BRANCH | HOME reaches sandbox agents | DEFERRED | plan, Not tested here |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### Strengths (across all iterations)
- The boot shim fails closed on anything it cannot trust (every round)
- One Windows full-path rule shared by board and shim (rounds 3 to 8)
- The prune keeps every row it cannot judge and decides outside the lock (rounds 2 to 8)
- Shim tests run the real BOOT_JS in a bare task environment with controls (every round)
