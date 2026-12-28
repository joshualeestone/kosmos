---
pre_challenge: true
method: challenge-loop
branch: builthint-11957
diff_hash: 98c9606918e209b6a8d9fba54df1dd21334d5a7d7623684d96d9f0d464fe88a1
validation: focused (guard set + focused tests, 9160 tests, 0 fail; no whole-suite local run, per Splinter 11-30; CI runs the suite)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-28T23:32:52Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes
**Total findings:** 1 (0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 10 NITs)
**Fixed:** 1 WARNING (plus 4 NITs) | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation (focused): every repo-wide guard test that lists and reads files (353 files) plus the five focused files
(engine/howhint-oncetoday-11957, engine/howhint, engine/howhint-cli-8935, server.builtwaiting-8934,
tools.windows-kosmos-cli-570): 9160 tests, 8977 pass, 0 fail, 183 skipped, on head a2c16f8d50 (the later commit
changes only the plan). Mutants: onceToday always true fails 6 tests including both CLI arms; removing the install/kosmos
gate fails the Mac arm; the sweep compared with !== instead of < fails the later-date test.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/howhint.js:218 — the old-day sweep removed marks dated on ANY other day, so two callers whose dates disagree (TZ, midnight) could remove each other's today mark repeatedly --> FIXED (47cf3a6303: only dates before the day; test "the sweep takes earlier days only" with a later-date control; mutant to !== fails it)
- [NIT] engine/howhint.js:1-32 — module header described only hint --> FIXED (47cf3a6303: a paragraph on onceToday and its fail-open rule)
- [NIT] engine/howhint.js:139 — launch-keyed daily marks are not capped by prune; only the sweep clears them --> kept the cross-agent sweep for that reason; recorded in the plan
- [NIT] engine/howhint-oncetoday-11957.test.js:73,86 — forget and race tests use the real clock (midnight crossing) --> left: the program form takes no injected clock, and adding a test-only seam to production code was rejected
- [NIT] untested branch: token name unreadable just now --> FIXED (47cf3a6303: test with an unreadable token file and a readable control)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 of the above (the comment written in iteration 1's fix)
- [NIT] engine/howhint.js:201 — the comment said callers whose clocks disagree "cannot keep removing each other's marks", true in one direction only --> FIXED (a2c16f8d50: the claim deleted; "never a later date" stays, guarded by the later-date test)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
**Converged** — no new actionable findings.
- [NIT] .claude/plans/builthint-11957.md:22 — plan described the first sweep design --> FIXED (375c0b0d14, plan only)
- [NIT] engine/howhint.js:203 — mixed time zones on one computer cost at most one extra showing per agent per day; not in the weakest premise --> FIXED (375c0b0d14, added to the plan's weakest premise)
- [NIT] engine/howhint.js:200-202 — "It" alone at a line end in the block comment
- [NIT] engine/howhint-oncetoday-11957.test.js:117 — inline win32 skip rather than skipOnWin32 (inline form is common; the Windows selector reads it)
- [NIT] tools/windows/kosmos-cli.js:3374 — passes ctx.env where the hint call passes env (the same object today)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/howhint.js:218 | BRANCH | sweep removed marks of any other day, not only earlier | FIXED | 47cf3a6303 |

### NITs (non-blocking, across all iterations)
- [NIT] engine/howhint.js header described only hint (iteration 1) -- fixed
- [NIT] launch daily marks uncapped by prune (iteration 1) -- by design, sweep clears them
- [NIT] real clock in forget and race tests (iteration 1) -- left
- [NIT] unreadable-token branch untested (iteration 1) -- fixed
- [NIT] overstated sweep comment (iteration 2) -- fixed by deletion
- [NIT] plan sweep wording, mixed time zones in weakest premise (iteration 3) -- fixed in the plan
- [NIT] comment reflow, inline win32 skip, ctx.env vs env (iteration 3) -- left

### Strengths (across all iterations)
- Mark made with wx; six processes at once give exactly one 1 and five 0s (iterations 1, 3)
- keptPlace extraction leaves hint() unchanged; existing howhint tests pass unchanged (iterations 1, 2, 3)
- Fails open on every path; the Mac CLI hides the line only on an exact 0, Windows only on !== false inside try (iterations 1, 2, 3)
- The daily mark is consulted only after every existing condition, so a repeat or a --waiting mark never spends the day's showing (iterations 2, 3)
- Tests have controls: a second agent, a later date, a longer name, a readable token (iterations 1, 3)
