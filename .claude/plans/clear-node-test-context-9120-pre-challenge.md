---
pre_challenge: true
method: challenge-loop
branch: clear-node-test-context-9120
diff_hash: fbefe4c14ccd0c4387737183767e97c7f2f00465439052a3d573c22fe0b9f491
validation: passed (focused per kosmos#9486: `tools/run-tests.sh --only tools.release-gate.test.js` = 72/72, rc 0, #9120 arm exercised; full suite delegated to CI)
subdir_audit: passed
timestamp: 2026-12-01T02:57:34Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 (converged on iteration 4)
**Converged:** Yes
**Total findings:** 2 WARNINGs, 1 CONVENTION (+ 5 NITs across iterations)
**Fixed:** 2 WARNINGs (+ 3 NITs) | **Deferred:** 1 CONVENTION | **Asked (awaiting user):** 0

Change: `tools/release.sh` step 1e runs the browser-check quarantine guard via `node --test`.
`node --test` sets `NODE_TEST_CONTEXT` in each per-file child, and a `node --test` whose file throws
at LOAD prints nothing and EXITS 0. When release.sh runs under `node --test` (its own release-gate
arms spawn it, and step 3's `yarn test` reaches those arms) step 1e's child inherited the var and a
guard that failed to load read as green. The fix clears `NODE_TEST_CONTEXT` for that one step-1e
invocation with `env -u`, so a load failure is rc 1 and step 1e refuses; a proving arm in
`tools.release-gate.test.js` pins it with a single-variable positive control.

Validation note: per the kosmos#9486 call (builders run focused tests + guards, CI runs the whole
suite), each validation pass (6.0, 6g, 6j) ran the focused canonical runner
`tools/run-tests.sh --only tools.release-gate.test.js` rather than the full `run-tests.sh` suite.
Every pass was 72/72, rc 0, with the `#9120` arm actually exercised (not mac-skipped). The full
suite runs in CI on the PR.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the WARNING cited `tools/release.sh:358`, a line this branch's
own initial-fix commit added)
- [WARNING] tools/release.sh:358 — Process-wide `unset NODE_TEST_CONTEXT` also strips the
  test-process marker `engine/store.js` `isTestProcess` reads, de-protecting other node children
  release.sh spawns under a bare `node --test`. --> FIXED (fd6e400be5): removed the script-wide
  unset; scoped `env -u NODE_TEST_CONTEXT` to step 1e's lone `node --test`.
- [NIT] tools.release-gate.test.js — `fs.rmSync` cleanup after throwing asserts, no try/finally;
  matches the file's existing convention. Left as-is.
- [NIT] tools.release-gate.test.js:959 — refusal regex matches the generic step-1e header; cause
  not asserted. Addressed in iteration 3 by the single-variable control.

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 1 CONVENTION, 1 NIT
**Self-generated:** 0 of the above (the CONVENTION is lineless -> BRANCH)
**Duplicates of prior findings (confirmed resolved):** 0
- [CONVENTION] .claude/plans/clear-node-test-context-9120.md — plan file name omits the documented
  `-<timestamp>` suffix. --> DEFERRED: the dominant repo practice omits it (~4257 of 4445 plan files
  on main carry no timestamp), both the challenge-loop Step-4 finder and the pre-challenge-gate hook
  match on `*<branch>*`, and the file is present, branch-matched, committed and tracked. Adding a
  timestamp would deviate from prevailing practice, not conform to it.
- [NIT] tools.release-gate.test.js:967 — positive control differed from the broken arm in two
  inputs. --> FIXED in iteration 3.

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the WARNING cited `tools.release-gate.test.js:956`, lines this
branch added)
- [WARNING] tools.release-gate.test.js:956 — the broken-load arm asserts only a generic step-1e
  refusal, and its positive control differed in two variables, so the pair did not isolate the load
  failure as the cause. --> FIXED (dc6c50ce94): the inline positive control now injects the same
  `NODE_TEST_CONTEXT=child`, so the pair differs in exactly one variable (guard-loadability).
- [NIT] tools.release-gate.test.js:967 — two-variable control. --> FIXED (dc6c50ce94).
- [NIT] tools.release-gate.test.js:541-555 — awkward comment hard wraps introduced by the iter-1
  edit. --> FIXED (dc6c50ce94): rewrapped.
- [NIT] tools/release.sh comment — long, and an unguarded "step 1e is the only node --test" claim
  that would rot. --> FIXED (dc6c50ce94): shortened and removed the unguarded claim.

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** 0 of the above
**Converged** — no new actionable findings. Reviewer independently verified: env -u composition and
portability (env -u used elsewhere in release.sh), the scoping rationale, the single-variable
control, matched assertion strings against live release.sh, the negative control's red-capability on
the pre-fix script, no new red to sibling arms, and that the plan-timestamp omission follows dominant
practice.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/release.sh:358 | SELF | script-wide unset strips the test-process marker other node children read | FIXED | fd6e400be5 |
| 2 | 2 | CONVENTION | .claude/plans/clear-node-test-context-9120.md | BRANCH | plan name omits documented -timestamp suffix | DEFERRED | dominant practice omits it; gate matches; present/committed |
| 3 | 3 | WARNING | tools.release-gate.test.js:956 | SELF | control did not isolate the load-failure as the cause of refusal | FIXED | dc6c50ce94 |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] tools.release-gate.test.js — cleanup after asserts without try/finally (iteration 1); matches file convention, left as-is.
- [NIT] tools.release-gate.test.js:959 — generic refusal regex (iteration 1); cause now isolated by the single-variable control.
- [NIT] tools.release-gate.test.js:967 — two-variable control (iterations 2, 3); fixed in dc6c50ce94.
- [NIT] tools.release-gate.test.js:541-555 — awkward comment wraps (iteration 3); fixed in dc6c50ce94.
- [NIT] tools/release.sh — long comment + unguarded "only node --test" claim (iteration 3); fixed in dc6c50ce94.

### Strengths (across all iterations)
- `env -u NODE_TEST_CONTEXT` composition is correct (KOSMOS_QUARANTINE_AT_VERSION passes through to node; only NODE_TEST_CONTEXT stripped) and portable (BSD env on macOS cut host, GNU env on Linux CI; env -u already used elsewhere in release.sh).
- Scoping the clear to the single step-1e invocation rather than a script-wide unset is the correct, minimal blast radius: other node children keep the test-process marker engine/store.js reads.
- The proving arm and its inline positive control form a genuine single-variable contrast; the negative control goes red on the pre-fix script and green on the fix (a real control, not a vacuous assertion). Assertion strings match the live release.sh.
- Documentation (plan + comments) is accurate and non-overclaiming: a real cut never carries NODE_TEST_CONTEXT so the change is a no-op there; the value is restoring fidelity to the test harness's own step-1e coverage.
