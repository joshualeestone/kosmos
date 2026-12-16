---
pre_challenge: true
method: challenge-loop
branch: refreshreg-10482
diff_hash: fca479dfa8233bfd3fa64e47a759a5739c5635e2916c9674bf7ede837f5dff3a
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo's type-check/lint-fix/test/build sequence, whose only real step is yarn test; validated instead with the runtime node and the no-schtasks preload: tools/pre-pr.sh (guards + changed tests) and the five touched test files, 90/90, listed below)
subdir_audit: passed
timestamp: 2026-12-16T15:11:32Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 (a fresh blind reviewer each round, given the standard prompt; the only change: `origin/main` as the diff base, because this box's local `main` is far behind)
**Converged:** Yes. Round 4 found no BLOCKER, WARNING or CONVENTION; its three NITs are fixed.
**Total findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 9 NITs
**Fixed:** 3 WARNINGs + 8 NITs | **Deferred:** 1 WARNING (documented trade-off) | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] engine/win32registration.js — the Kosmos.exe child is not awaited; on Windows it outlives the board and could hold its image in the install folder while an update or rollback swaps it (the swap would stop as `held`, naming "a program may still be running") --> first DEFERRED as a trade-off on the premise "the step runs after the board listens"; that premise was false (iteration 2) and the deferral was reopened; resolved by the move in iteration 2 (eb5e8564a5), the residual written up honestly in the plan.
- [NIT] engine/win32registration.test.js — the timeout fixture was hand-built (`code: 'ETIMEDOUT'`), not execFile's real shape (`killed: true`, code null), so a real timeout logged "it failed" --> FIXED (3528dce827): runFailure reads `killed`; the test uses a real execFile time-limit kill.
- [NIT] server.js — the comment said "off the board's thread" though the first checks are synchronous --> FIXED (3528dce827)
- [NIT] engine/win32registration.js — the env guard is a second safety behind knowsFlag; say so --> FIXED (3528dce827)
- [NIT] a plain launch now registers twice; say so in the plan --> FIXED (3528dce827)

#### Iteration 2
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] server.js — the call was in the `require.main === module` boot block, BEFORE start()/listen and the hand-off, so the plan's "runs after the board listens" was false: a new build dying while starting would already have started a child from the install folder (the rollback case), and a board that hands off ran it too --> FIXED (eb5e8564a5): moved into `start().then(...)` once the board answers on its port; a test pins it there and fails on the boot-block version (control run).
- [WARNING] engine/win32registration.js — the child is never awaited or ended, and nothing tells the updater --> DEFERRED (documented trade-off in the plan): after the move it cannot overlap the updater's confirm-or-roll-back; the residual is a person pressing Roll back or Update within a second or two of a board start, ending in a recoverable `held`. Rejected with reasons: the swap enumerating or ending processes in the updater's critical path; recording a pid for the held message; ending it at board exit (the updater ends the board's process outright). What would change it: a `held` update traced to this step.
- [NIT] tools.win-registration-10482.test.js — a character-distance placement check --> FIXED (eb5e8564a5): reads the start().then block instead.
- [NIT] engine/win32registration.js — a throwing owner check skipped silently --> FIXED (eb5e8564a5): logged, with a test.

#### Iteration 3
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
- [WARNING] engine/win32registration.js — a seam throwing synchronously inside the Promise executor rejected the promise; the board drops it, so the rejection would be unhandled and end the board --> FIXED (e57ff6ea40): the body runs inside a guard that always resolves, the exe check is guarded, knowsFlag is called inside `.then`; server.js adds a `.catch`; a test throws from each seam and fails on the round-2 module (control run).
- [NIT] tools/windows/KosmosLauncher.cs — the uninstall could, in principle, have an entry re-added by a child started in a board's first seconds --> documented in the plan as a trade-off (the uninstall does not take the install lock, so the child taking it would not close it; changing the uninstall is beyond this card).
- [NIT] engine/win32registration.js — a hand-assembled build with no manifest logs "not a Kosmos build" at every start --> not changed: one informative line per board start, only for a hand-assembled build.

#### Iteration 4
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Converged** — no new actionable findings.
- [NIT] the plan's Change and Test sections still described the old placement --> FIXED (7d591078e8)
- [NIT] begin()'s body indented one level too deep --> FIXED (7d591078e8, whitespace only: `git diff -w` empty)
- [NIT] a launch and the board can register at the same moment (two shortcut saves) --> written into the plan (7d591078e8)

### Final Ledger

| # | Iter | Category | File:Line | Description | Status | Resolution |
|---|------|----------|-----------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/win32registration.js | child holds the install folder during a swap | FIXED (reopened) | eb5e8564a5 (moved after listen) + plan |
| 2 | 2 | WARNING | server.js | call in the boot block, before listening | FIXED | eb5e8564a5 |
| 3 | 2 | WARNING | engine/win32registration.js | child never awaited or ended | DEFERRED | plan trade-off, alternatives rejected with reasons |
| 4 | 3 | WARNING | engine/win32registration.js | synchronous throw rejects a dropped promise | FIXED | e57ff6ea40 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### Validation actually run (the helper could not run here)
- tools/pre-pr.sh with QUEUED_HEAVY_LIB set to this worktree: guards and changed tests. Reds that are identical on unchanged origin/main on this box (run in a separate detached worktree): tools/test-connector-verbs.sh, tools/test-mktemp-template-4298.sh; and server.runfolder-1765.test.js (403 in this agent's environment, same on main).
- The five touched test files after the last commit: engine/win32registration.test.js, tools.win-registration-10482.test.js, tools.win-installer-native.test.js, tools.win-launcher-native.test.js, engine/win32runfolder.test.js: 90 passed, 0 failed.
- tools/windows/verify-launcher.ps1: OK (the committed signed Kosmos.exe reproduces from KosmosLauncher.cs); KosmosLauncher.cs unchanged since.
- Device check on the Windows box with the FINAL code: Path entry removed, board restarted from its task only, board answered 09:10:39.348 local, board.log "refreshed" 7 ms later, Path entry back, no Kosmos.exe left running, Start menu shortcut untouched; restored byte-equal.

### NITs (non-blocking, across all iterations)
- hand-assembled build logs "not a Kosmos build" at each start (iteration 3, left as is)

### Strengths (across all iterations)
- One shared RegisterHere for a launch and the flag, with a source test that fails on a second copy of the Path step (iterations 1-4)
- The flag answered at the top of Main, honouring IsKosmosBuild and the #1765 unsafe-folder rule before registering (iterations 1-4)
- Layered board-side guards: owner check, bundle root, the flag read from the exe as UTF-16 before running it, the env guard (iterations 1-4)
- Tests built from real shapes: a real execFile time-limit kill; the built launcher run only where it must refuse (iterations 3-4)
