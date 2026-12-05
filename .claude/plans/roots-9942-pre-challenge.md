---
pre_challenge: true
method: challenge-loop
branch: roots-9942
diff_hash: 342438bdc74a8e7de583267b87184d43fa189529a6ce9044d58ca724bfcb33d3
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo type-check step; validated instead by running the new test file and the policy tests with the no-schtasks preload, listed below)
subdir_audit: passed
timestamp: 2026-12-05T03:58:54Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 (fresh blind reviewer each round, given the code and the plan)
**Converged:** No. Round 4 found no BLOCKER and no false clean on Windows; its one WARNING and three NITs were fixed and not re-reviewed.

#### Iteration 1
- [BLOCKER] one home for all rows; an AGENT_WORKFORCE_HOME-only sandbox read Isolated. FIXED, test added.
- [BLOCKER] raw string compare missed a respelled real folder. FIXED (samePath), test added.
- [WARNING] Linux unit folder; [WARNING] Windows agents' Claude folder; [WARNING] tests too kind. FIXED.

#### Iteration 2
- [BLOCKER] Windows agents run as tasks with no environment; their folders follow only the roots file. FIXED: agent-side rows, tests.
- [BLOCKER] Mac/Linux agents' Claude folder ignores the board's CLAUDE_CONFIG_DIR. FIXED, test (Mac CI).

#### Iteration 3
- [BLOCKER] a sandbox moving only profile folders read as the product's own. FIXED, test.
- [WARNING] shared tmux server not counted. FIXED via sandbox.audit, test (Mac CI).
- [NIT] task-name collision warning added.

#### Iteration 4
- No issues found that give a false clean on Windows.
- [WARNING] Mac/Linux: the board's own real HOME still read. FIXED: board-home row.
- [NIT] relative data root threw; [NIT] case-sensitive strip. FIXED.

### Validation actually run (this Windows box, no-schtasks preload)
- tools.print-roots-9942.test.js: 10 pass, 2 skipped (the Mac/Linux arms, which run on Mac/Linux CI).
- engine.reachable, fixture-discipline, no-name-refs-3071, windows-tests-1777: green.

#### Iteration 5
- No issues found that give a false clean for the cases rounds 1-4 fixed.
- [WARNING] Mac case-sensitive compare and links. FIXED (case fold on darwin, realpath), test.
- [WARNING] a real tmux program as the stub. FIXED (full-size check unless TMUX_TMPDIR), test.
- [NIT] any AGENT_WORKFORCE_* is a sandbox; unresolved is flagged; inclusion assertion. FIXED.

#### Iteration 6
- No issues found at BLOCKER level.
- [WARNING] the real Mac board read as a sandbox (CLI exports TMUX_BIN). FIXED, test.
- [WARNING] a bare tmux name passed as a stub. FIXED, test; wrapper scripts are a stated limit.
- [NIT] unresolved rows marked; case-fold test. FIXED.

#### Iteration 7
- No issues found at BLOCKER level.
- [WARNING] inherited TMUX_TMPDIR counted as private. FIXED, test.
- [WARNING] a stub-only environment read as the product. FIXED, test.
- [NIT] bare name / directory / missing path as stub. FIXED, test.

#### Iteration 8 (cap)
- No issues found at BLOCKER level.
- [WARNING] a real board with a small launcher-picked tmux shim reads as sandboxed. CARRIED to #9942.
- [WARNING] an inherited KOSMOS_TMUX_BIN_PICKED makes the CLI swap a stub for the real tmux, unseen here. CARRIED to #9942.
- [NIT] the /usr/bin/tmux arm does not exercise the size rule on macOS.
