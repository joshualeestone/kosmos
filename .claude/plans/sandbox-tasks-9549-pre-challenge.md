---
pre_challenge: true
method: challenge-loop
branch: sandbox-tasks-9549
diff_hash: 38c64f27a1bd14f81f6724bd5ca666587d176fb615023cff136f67393fb9c68e
validation: passed (box-safe equivalent; the generic helper was not run, see below)
subdir_audit: passed
timestamp: 2026-12-01T04:22:44Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5 (fresh blind reviewer each round)
**Converged:** Yes. Round 5 returned no new BLOCKER, WARNING or CONVENTION after deduplication; its two non-NIT items matched entries already deferred to kosmos#9557.
**Total findings:** 22 (1 BLOCKER, 11 WARNINGs, 3 CONVENTIONs, plus NITs)
**Fixed:** 13 | **Deferred:** 3 (to kosmos#9557, with reasoning) | **Asked (awaiting user):** 0

**Validation, stated exactly.** The skill's generic `validation_log_run_or_skip` was NOT run: for this repo it runs `yarn test` (= `bash tools/run-tests.sh`, the whole suite with no schtasks preload), which on this Windows box makes thousands of REAL Task Scheduler calls. Instead, on the final rebased commit, through `kosmos-scripts/no-schtasks-preload.cjs`:
- the six policy tests (fixture-discipline, no-name-refs-3071, engine.reachable, windows-tests-1777, win32-separator-guard, windows-coupling-audit-1732): all pass;
- every test file mentioning win32job, delete-leftover or remove.js (113 files), run on this branch AND on a clean worktree of main, compared by fail count and failing names: no file differs except the new test file (absent on main), and none fails on either side;
- the new and changed test files (14 + 21 + 8, plus win32job.test.js 30) under an 8.3 TEMP as well.
One mid-loop comparison showed a `server.test.js` #338 failure on the branch only; it watches engine files on disk and I was editing them during that run. Re-run alone: 1 test, 1 pass. The final comparison was run with no edits in flight.
- Listing-only check on the box (no task changed): product roster 83 agents; sandbox (`AGENT_WORKFORCE_DATA`) 0; `KOSMOS_WORLD=zz9549listonly` 0. All 89 real `/V` rows read whole (28 fields).

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 1 BLOCKER, 5 WARNINGs, 2 CONVENTIONs (incl. the pre-loop posture stamp), 6 NITs
- [CONVENTION] .claude/plans/sandbox-tasks-9549.md: no `**Posture:**` stamp --> FIXED (7ef043a)
- [BLOCKER] engine/win32job.js install/installSteps: `/Create /F` unguarded; a model/account change on a same-named sandbox agent would overwrite the REAL task with the sandbox's shim --> FIXED (guard in shared installPlan; test)
- [WARNING] engine/delete-leftover.js: a sandbox refusal read as a Task Scheduler failure and told the person to delete the task by hand --> FIXED (up-front refusal in delSteps)
- [WARNING] engine/remove.js jobOps: refusal reason lost (Boolean) --> FIXED (up-front refusals in removeInner/restartSteps with the sentence and refusedBy)
- [WARNING] engine/win32job.js per-name reads unfiltered, undocumented --> FIXED (documented why: create's duplicate-name refusal needs them)
- [WARNING] engine/win32board.js board/watchdog tasks reachable --> DEFERRED: out of scope (agent tasks); filed kosmos#9557
- [WARNING] no test of the consuming routes --> FIXED (restart route test)
- [CONVENTION] engine/win32job.js: new block separated disable()'s JSDoc --> FIXED (block moved above it)
- Also found by the box run, same iteration: guard tripped remove.win32-restart-3431 (#6183 steps through remove.js's runner, no stand-in) --> FIXED

#### Iteration 2
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] engine/win32job.js guardBoot: the live-execution exemption assumed run() reads that gate; it does not (uninstall CLI, scripts) --> FIXED (skip only on a stand-in or a test run, run()'s own predicate)
- [WARNING] engine/remove.js restoreInner: no up-front refusal; a refused enable still took the card off the removed list --> FIXED (refusal before the record leaves; test)
- [WARNING] engine/remove.js removeInner refusal untested --> FIXED (remove route test)

#### Iteration 3
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] engine/delete-leftover.js:1368 refusal untested --> FIXED (test in delete-leftover.win32-leftover-task-8471)
- [WARNING] plan: known gaps had no card number --> FIXED (kosmos#9557 filed and named)
- [NIT] wording for a task read whole with no program --> fixed

#### Iteration 4
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] engine/remove.js:2519, win32job.js step forms: synchronous /Query /XML inside the async restart path --> DEFERRED: sandboxed boards only (the product never reaches it), one read per act, correctness unchanged; doing it right means yielding through remove.js's runner. Recorded on kosmos#9557 (comment 7300335931) and in the plan.
- [WARNING] engine/win32job.js: "absent" read only from English error text; a sandbox on another Windows language could not register its own new task --> FIXED (locale-free machineTaskPaths fallback; test with a German answer and its control)
- [CONVENTION] plan described the dropped live-execution rule --> FIXED

#### Iteration 5
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Duplicates of prior findings:** 2 (HOME-only sandbox --> DEFERRED #9557; sync read in async path --> DEFERRED #9557)
**Converged** -- no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Description | Status | Resolution |
|---|------|----------|-----------|-------------|--------|------------|
| 1 | 1 | CONVENTION | plan | no posture stamp | FIXED | 7ef043a |
| 2 | 1 | BLOCKER | win32job.js installPlan | /Create /F over a real task | FIXED | iter 1 commit |
| 3 | 1 | WARNING | delete-leftover.js delSteps | misleading "delete by hand" | FIXED | iter 1 commit |
| 4 | 1 | WARNING | remove.js jobOps | reason lost | FIXED | iter 1 commit |
| 5 | 1 | WARNING | win32job.js reads | unfiltered reads undocumented | FIXED | iter 1 commit |
| 6 | 1 | WARNING | win32board.js | board/watchdog tasks reachable | DEFERRED | kosmos#9557 |
| 7 | 1 | WARNING | tests | consuming routes untested | FIXED | iter 1 commit |
| 8 | 1 | CONVENTION | win32job.js | JSDoc separated | FIXED | iter 1 commit |
| 9 | 1 | WARNING | win32job.js guardBoot | broke a test driving remove.js's runner | FIXED | iter 1 commit |
| 10 | 2 | WARNING | win32job.js guardBoot | live-execution premise wrong | FIXED | iter 2 commit |
| 11 | 2 | WARNING | remove.js restoreInner | put-back unguarded up front | FIXED | iter 2 commit |
| 12 | 2 | WARNING | remove.js removeInner | refusal untested | FIXED | iter 2 commit |
| 13 | 3 | WARNING | delete-leftover.js | refusal untested | FIXED | iter 3 commit |
| 14 | 3 | WARNING | plan | gaps without a card | FIXED | kosmos#9557 |
| 15 | 4 | WARNING | remove.js/win32job.js | sync read in async path | DEFERRED | kosmos#9557 |
| 16 | 4 | WARNING | win32job.js | English-only absence | FIXED | iter 4 commit |
| 17 | 4 | CONVENTION | plan | stale guard rule | FIXED | iter 4 commit |
| 18 | 2/5 | WARNING | win32job.js sandboxBootPath | HOME-only sandbox not covered | DEFERRED | kosmos#9557 |

### NITs (non-blocking, across all iterations)
- verboseCsvFields required exactly 28 fields (fixed: must reach Task To Run); dead length check (removed); quoted-token match (done); setSandboxGuard clears memos (done) -- iter 1
- '' vs null sentinel for "sandboxed, anchor unknown" -- iter 1, left (both fail closed)
- /V costs more per poll in a sandbox (noted in code) -- iter 2
- the delete and remove PLANS still offer an act the guard will refuse (hard to reach: the roster hides those rows) -- iter 3, 5
- an 8.3 vs long spelling of the same data root, or a non-ASCII one, refuses the board's own task (fail closed) -- iter 4, 5
- repeated reads per act (route + step) -- iter 5

### Strengths (across all iterations)
- One choke point: every act on an agent task, and installPlan shared by install/installSteps, asks the guard; every /Change, /End, /Run, /Delete, /Create on `Kosmos\agent-*` in engine/ and server.js goes through it (iter 4, 5 grep).
- Ownership read from the task itself (its quoted anchored supervisor-boot.js), via anchorDir's existing world-vs-sandbox split: no side record to drift; the product's queries are unchanged and pinned.
- Fails closed on an unreadable task or an unnamable anchor; tests use the real install's task line, the real /V row shape with raw quotes, and controls that can fail.

**Amended 2026-12-01 (after convergence):** CI shell shard 2/2 failed `tools/check-frozen-roots.js engine` on `engine/win32job.js:FOLDER_MEMO`, a false positive (a plain object literal; the reader runs past its statement into `function folderRows()`, which now reaches os.homedir() at call time via sandboxBootPath). As Splinter directed, the guard's own named-debt list (`KNOWN`) now carries it, printed on every run, with both path spellings. No engine code changed. diff_hash recomputed for this commit.
