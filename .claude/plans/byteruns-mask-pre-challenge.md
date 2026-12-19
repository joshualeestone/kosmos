---
pre_challenge: true
method: challenge-loop
branch: byteruns-mask
diff_hash: 27feef5d51a7cdd8e93c82e7501507ad8a2ef1e2997eec6f029fb08ba6bae363
validation: passed
subdir_audit: passed
timestamp: 2026-12-18T04:05:17Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5 (blind readers, Opus, reading only)
**Converged:** Yes. Round 5 found no BLOCKER and no WARNING, and 2 NITs.
**Scope:** origin/main...9661c112ca. Decisions are in .claude/plans/byteruns-mask.md.

Validation: validation_log_run_or_skip passed on 9661c112ca (stack typescript, hash 27feef5d51a7), audit 0. It runs the
pre-PR selection, which includes the changed files: 1347 tests, 1336 passed, 0 failed, 11 skipped. The whole suite is CI's.

### Per-Iteration Breakdown

#### Iteration 1
- [WARNING] a list printed over several lines was missed --> FIXED, the lines are read together
- [WARNING] a labelled run kept some numbers, because masking ran after the redactor --> FIXED, masking runs first
- [WARNING] a full stop after a run was read as a decimal point --> FIXED
- [WARNING] padding around a key could hide it from the half-of-them rule --> FIXED, any 16 in a row
- [NIT] six smaller points (pattern stack depth, test sandbox, CPU time, the redactor path, the finding's reason, the shared cases) --> FIXED

#### Iteration 2
- [WARNING] two: the limits (half of them, 32, 255, decimals, the gap) had no tests --> FIXED, one test each
- [NIT] five: two FIXED, three written into the plan, one left

#### Iteration 3
- [WARNING] a test could fail at random on the time in the file --> FIXED, a fixed time and only the masked text is read
- [WARNING] two: forms that are not caught (spaces only, signed bytes, a line break written out twice) --> written into the plan, left out on purpose to keep the rule narrow
- [NIT] three: one FIXED, two written into the plan

#### Iteration 4
- [WARNING] the fix to a line's lead had no test, and a pattern with the y flag could cut a line --> FIXED, with a test

#### Iteration 5
- No BLOCKER, no WARNING (round 4's speed point fixed before it: the lead is tried at a line's start only, with a CPU-time test)
- [NIT] a check that can no longer be false is kept as a backstop --> LEFT
- [NIT] the CPU-time test depends on the slow form staying slow --> LEFT

### Deliberate breaks
Each place and each limit was broken alone and turned a test red: the feedback scrub, the community guard, lines read
together, the time before a line, cards, the window of 16, the half rule, 32, 255, decimals, the gap, a written-out line
break, the order of masking and the redactor, the cut mark, the lead's flags, its start, and its speed.
Also from the full run: the rule that tests take real cards from test-support/fleet (two tests now do).
