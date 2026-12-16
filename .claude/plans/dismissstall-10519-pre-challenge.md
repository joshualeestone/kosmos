---
pre_challenge: true
method: challenge-loop
branch: dismissstall-10519
diff_hash: dab9023a0cd86b9a316cb36509cd97c0d5dad294598c33b713184b37b1d3b91d
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo's type-check/lint-fix/test/build sequence, whose only real step is yarn test; validated instead with the runtime node and the no-schtasks preload: tools/pre-pr.sh (guards + changed tests) and the touched and policy test files, 120/121 with 1 skip, listed below)
subdir_audit: passed
timestamp: 2026-12-16T16:26:02Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7 (a fresh blind reviewer each round, the standard prompt; the only change: `origin/main` as the diff base, because this box's local `main` is far behind)
**Converged:** Yes. Round 7's only WARNING was the page follow-up already deferred in round 6; its NITs were a comment (fixed) and two accepted trade-offs.
**Total findings:** 0 BLOCKERs, 6 WARNINGs, 2 CONVENTIONs, 17 NITs
**Fixed:** 5 WARNINGs + 2 CONVENTIONs + 12 NITs | **Deferred:** 1 WARNING (a page follow-up; the engine already covers its outcome) | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] engine/projects.js — a bare give-up dismissal was swept by a stall longer than the gone window, so the give-up came back when the stall cleared --> FIXED (b3b42f4921): `dismissalStands`, the sweep's own rule; test fails on the version before.
- [NIT] STALL_COMPOUNDABLE held reasons that can never carry a stall --> FIXED (trimmed to crash_loop, own_bound, kos_refused)
- [NIT] a CONTROL message worded backwards --> FIXED
- [NIT] no direct test of the one-way rule --> covered by behaviour tests

#### Iteration 2
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] engine/projects.js — a with-stall dismissal's cover never lapsed, so a later separate stall was hidden --> FIXED (9c51464f16): narrowing on the existing gone clock; flicker case tested.
- [NIT] tests only own_bound --> FIXED (all three reasons)
- [NIT] question-with-stall fixture is synthetic --> FIXED (commented)
- [NIT] comment names states, not reasons --> FIXED

#### Iteration 3
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] the stall that broke through was worded as the give-up already dismissed --> FIXED (a5af979eb0): `needsShownAs` says 'delivery_stall' there; engine only, both surfaces already word it.
- [WARNING] a with-stall dismissal did not cover the stall once the give-up cleared --> FIXED (a5af979eb0): covers either half, narrows to it.
- [CONVENTION] the plan's control count was stale --> FIXED (re-run: 9 of 10 fail on main)
- [NIT] page memberInStep, a pre-stall key within one poll --> DEFERRED: page follow-up (see iteration 6)
- [NIT] dismissalNarrowsTo duplicated dismissalCovers --> FIXED (covers is built on it)
- [NIT] constants declared after first use --> FIXED

#### Iteration 4
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] the mirror of iteration 1: a bare stall dismissal was swept by a give-up raised beside it --> FIXED (cda234d361); test fails on the version before.
- [NIT] one clock for both halves --> commented as a deliberate trade-off
- [NIT] dismissNeeds parsed the compound by hand --> FIXED (withStallParts)
- [NIT] page follow-up not linked --> recorded on #10519 with the PR

#### Iteration 5
**New findings:** 0 BLOCKERs, 0 WARNINGs, 1 CONVENTION, 3 NITs
- [CONVENTION] STALL_COMPOUNDABLE rests on deliveryStallOf's idle-or-working rule with nothing pinning it --> FIXED (e179461434): GUARD test, behavioural and source; control widens the rule in a copy of status.js and it fails.
- [NIT] upgrade effect not in the plan --> FIXED
- [NIT] no race test for the narrow write --> noted in the plan (reuses the existing per-member guard)
- [NIT] shared clock may start while the key is null --> accepted as written

#### Iteration 6
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] web/index.html memberInStep is looser than the key the page sends (the mirror of iteration 3's NIT) --> DEFERRED: a page change; the engine already covers the outcome (dismissalNarrowsTo); both directions recorded in the plan and on #10519 as one page follow-up.
- [NIT] narrow must run before dismissalStands, unenforced --> FIXED (🛑 ORDER comment)
- [NIT] 'delivery_stall' literal twice --> FIXED (STALL_REASON)
- [NIT] the guard's source match can false-alarm --> FIXED (message says so)
- [NIT] shared clock not in the plan's Not-tested list --> FIXED

#### Iteration 7
**New findings:** 0 BLOCKERs, 0 WARNINGs (its WARNING duplicates iteration 6's deferred page follow-up), 0 CONVENTIONs, 3 NITs
**Converged.**
- [NIT] dismissalStands comment said "one case" --> FIXED (ce89d259ac)
- [NIT] shared clock, guard text match --> accepted, documented

### Final Ledger

| # | Iter | Category | File:Line | Description | Status | Resolution |
|---|------|----------|-----------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/projects.js sweep | bare dismissal swept by a long stall | FIXED | b3b42f4921 |
| 2 | 2 | WARNING | engine/projects.js | with-stall cover never lapsed | FIXED | 9c51464f16 |
| 3 | 3 | WARNING | engine/projects.js | stall worded as the dismissed give-up | FIXED | a5af979eb0 |
| 4 | 3 | WARNING | engine/projects.js | stall not covered once give-up cleared | FIXED | a5af979eb0 |
| 5 | 3 | CONVENTION | plan | stale control count | FIXED | a5af979eb0 |
| 6 | 4 | WARNING | engine/projects.js | bare stall dismissal swept by a give-up | FIXED | cda234d361 |
| 7 | 5 | CONVENTION | engine/projects.js | STALL_COMPOUNDABLE premise unpinned | FIXED | e179461434 |
| 8 | 6 | WARNING | web/index.html memberInStep | page step rule looser than the key | DEFERRED | page follow-up on #10519; engine covers the outcome |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### Validation actually run (the helper could not run here)
- tools/pre-pr.sh with QUEUED_HEAVY_LIB set to this worktree (at the first commit): reds identical on unchanged origin/main on this box: tools/test-connector-verbs.sh, tools/test-mktemp-template-4298.sh. No Node test red.
- After the last commit: engine/projects-dismissstall-10519, projects-stall-10009, projects-needsquiet-6341, projects-heldkey-7931, projects-needskey-7108, web.onestate-10009, web.project-needs-you-5688, fixture-discipline, no-name-refs-3071, test-support.tmpscope-first-9104, engine.reachable: 120 passed, 0 failed, 1 skipped.
- server.project-needs-dismiss-6341 fails identically on main when run from this agent's shell ("a fully-sandboxed board must not enforce"); it passed inside pre-pr.

### NITs (non-blocking, across all iterations)
- one gone clock for both halves of a with-stall dismissal (iterations 4, 5, 7; documented)
- guard test's source-text match can false-alarm on a reformat (iterations 6, 7; message says so)

### Strengths (across all iterations)
- One parser for the compound key (withStallParts) shared by the cover, stand, narrow rules and dismissNeeds
- The quiet rule and the sweep rule kept apart on purpose, so a stall breaks through without throwing a dismissal away
- No page or iPhone change, checked against both readers; every needsYouHere value is one both already word
- Tests on real fleet cards with a control in each scenario; each review's new test fails on the version before it
