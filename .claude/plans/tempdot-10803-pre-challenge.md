---
pre_challenge: true
method: challenge-loop
branch: tempdot-10803
diff_hash: 605cd967635ed3c9de9403f554127954fc8902965a3eb88075c39abb04ca549a
validation: passed
subdir_audit: passed
timestamp: 2026-12-12T11:49:11Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary: tempdot-10803 (kosmos#10803, the gap #10913's review found)

**Iterations:** 1, blind (Sonnet). **Converged:** no blocker, no warning; its nits are fixed.

### Round 1 (Sonnet): 0 blockers, 0 warnings, 3 nits
- Every caller of reachesRealHome (accounts.js, create.js twice, trust.js, agytrust.js) writes under .claude, .claude-*, .codex or .gemini, or ~/.claude.json: covered.
- [NIT] ~/.claude.json (a file in the home) slipped the first pattern. FIXED: ([-.]|$), with tests for AGENT_WORKFORCE_HOME and TMPDIR naming it.
- [NIT] a board home in ~/.claude-<x>, ~/.codex-<x> or ~/.gemini-<x> is now refused. Kept and said in the comment: those names are the tools' own.
- [NIT] the board-home arm also had TMPDIR in the setting folder. FIXED: tested alone.

## Validation
- engine tests naming the test-board rule plus trust/agytrust (514 tests, 492 pass, 22 skip, 0 fail) on the rebased branch.
- The new test fails against the previous testboardhome.js, and the .claude.json arm fails against the first pattern (controls).

## Subdir audit
Touched: engine/testboardhome.js, engine/testboardhome-10803.test.js, .claude/plans.
