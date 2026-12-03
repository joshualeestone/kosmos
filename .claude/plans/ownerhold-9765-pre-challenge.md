---
pre_challenge: true
method: challenge-loop
branch: ownerhold-9765
diff_hash: fd4c472a9bbd3ce795b0a977e9a3ba0a05100e0814c11263334bb0795de40774
validation: passed (focused, per Splinter 11-30: 402/402 federation set; 253/253 fedseats files at the last change)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-03T05:16:26Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped after iteration 8 by Splinter's standing rule for this lane (2026-10-22, restated
2026-10-26): "past round 8 only an open BLOCKER continues". Iteration 8 raised no BLOCKER; every iteration raised 0
BLOCKERs. Iteration 8's three WARNINGs were a test name (fixed), a disclosed product trade-off (now stated in the plan)
and an optional bound on inert holds (deferred).
**Total findings:** 62 (0 BLOCKERs, 25 WARNINGs, 0 CONVENTIONs, 37 NITs)
**Fixed:** 33 | **Deferred:** 6 | **Asked (awaiting user):** 0

Validation is focused, not the whole suite (Splinter 2026-11-30): engine/fedseats.test.js,
engine/fedseats.ownremove-7028.test.js, engine/fedseats.ownseal-4658.test.js, server.fedmembers-4649,
server.ownremove-7028, server.federation-3311, server.fedmsg-3311, server.ownallow-4658, server.ownpostvalve-5902,
engine.reachable, tools.every-test-runs, no-name-refs-3071, no-brand-refs-1881: 402/402 after iteration 7; iteration
8's change was a test name and plan text (253/253 on the two fedseats files). Mutants run by hand after each round,
each restored from a copy: no hold, no flush, release on "check returned", release on the epoch moving, pin test
ignored, pin time ignored, no ownRemove hold, no drop on a failed remove, no drop when unreadable afterwards,
noteKeyHold failing open, holds lost when the seat stops, an unseen hold forgotten, the hold noted after the link
gate: all caught. One survives, recorded in the plan: "drop every hold for that computer" (needs two overlapping
removes of one computer, which sealStep runs in turn).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/fedseats.js:2122 - hold released when a check returns, not when the key changes --> FIXED (ab11c03c4e): release tied to the removed party's pin
- [WARNING] engine/fedseats.js:2123 - room line false for a removed person never pinned --> FIXED (ab11c03c4e)
- [WARNING] engine/fedseats.js:1139 - removing an own computer not covered --> FIXED (ab11c03c4e)
- [WARNING] engine/fedseats.js:2122 - outage holds then drops posts --> DEFERRED: deliberate fail-closed, stated in the plan
- [NIT] seat missing or replaced, `now` naming, untested arms --> FIXED (ab11c03c4e)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 (the epoch clause from iteration 1)
- [WARNING] engine/fedseats.js:1441 - epoch clause releases while the removed guest is still pinned --> FIXED (f06817d77a)
- [WARNING] engine/fedseats.js:1431 - holds lost on seat replacement or restart --> FIXED for replacement (f89c86adf2); restart DEFERRED, stated in the plan
- [WARNING] tests did not pin the dangerous arm --> FIXED (f06817d77a): rotation-for-someone-else test
- [NIT] wording, unbounded holds, route gap --> FIXED (f06817d77a, f89c86adf2)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 (ownRemove hold from iteration 1)
- [WARNING] engine/fedseats.js:1143 - a failed ownRemove leaves a hold forever --> FIXED (f89c86adf2)
- [WARNING] plan - seat-replacement residual narrower than the code --> FIXED (f89c86adf2): holds per project
- [WARNING] plan - "remove line is now true" overclaimed --> FIXED (f89c86adf2)
- [WARNING] engine/fedseats.js:1445 - an edge missing from the list --> FIXED (f89c86adf2): stated residual
- [NIT] route gap precision, late pin, Allow and Remove together, wording, note per post --> FIXED or noted

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 2 (wording and unreadable branch from iteration 3)
- [WARNING] engine/fedseats.js:1148 - unreadable-afterwards ownRemove keeps a permanent hold --> FIXED (c88312d14a)
- [WARNING] engine/fedseats.js:2153 - "no longer has this room's key" inaccurate --> FIXED (c88312d14a)
- [WARNING] engine/fedseats.js:681 - noteKeyHold fails open on an unreadable record --> FIXED (c88312d14a)
- [NIT] hold pruned early for a late pin, predicate side effects, stop/stopAll --> late pin FIXED in iteration 5; others noted

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 (pruning from iteration 1)
- [WARNING] engine/fedseats.js:1459 - a late pin escapes a hold already pruned (reproduced by the reviewer) --> FIXED (34957c01b5)
- [WARNING] engine/fedseats.js:681 - afterRemove skips the hold when the link cannot be read --> FIXED (34957c01b5)
- [NIT] unreadable `at`, no-edge test half, afterRemove doc, wording --> FIXED (34957c01b5, d17a0033bc)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 2 (lazy `at` and dropKeyHold from iterations 3-5)
- [WARNING] engine/fedseats.js:1439 - lazily adopted pin time binds to a later pin --> FIXED (d17a0033bc)
- [WARNING] engine/fedseats.js:1448 - dropKeyHold drops every hold for the computer --> FIXED (d17a0033bc)
- [WARNING] engine/fedseats.js:1472 - holds never forgotten --> FIXED in d17a0033bc, reverted in iteration 7 (see there)
- [WARNING] plan - guest and own in-flight windows differ --> FIXED (d17a0033bc)
- [NIT] comment hygiene, wording, tests --> FIXED (d17a0033bc)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 2 (both from iteration 6's clear-on-stop)
- [WARNING] engine/fedseats.js:1721 - clear in stop() treats an unreadable links record as unshared --> FIXED (97a4039256): clear removed
- [WARNING] test and plan did not follow the delete route's order --> FIXED (97a4039256): test removed, inertness stated as reasoned
- [NIT] unbounded unseen holds, stopAll, docstring, room line, drop note --> docstring FIXED; rest noted

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] engine/fedseats.test.js - test name claimed the 60 s pass --> FIXED (1d325c6be4)
- [WARNING] engine/fedseats.js - outage drops posts after the hour --> DEFERRED: trade-off, now stated in the plan
- [WARNING] engine/fedseats.js - unseen guest holds never reaped --> DEFERRED: inert, a few bytes per remove
- [NIT] plan duplicate claim, flush on rejection, "synchronously" --> plan FIXED (1d325c6be4); rejection arm noted
- Loop stopped here by the 8-round rule (see Summary).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/fedseats.js:2122 | BRANCH | release on check returned | FIXED | ab11c03c4e |
| 2 | 1 | WARNING | engine/fedseats.js:2123 | BRANCH | room line for never pinned | FIXED | ab11c03c4e |
| 3 | 1 | WARNING | engine/fedseats.js:1139 | BRANCH | own computer remove | FIXED | ab11c03c4e |
| 4 | 1 | WARNING | engine/fedseats.js:2122 | BRANCH | outage drops posts | DEFERRED | fail-closed by design, in plan |
| 5 | 2 | WARNING | engine/fedseats.js:1441 | SELF | epoch releases while pinned | FIXED | f06817d77a |
| 6 | 2 | WARNING | engine/fedseats.js:1431 | BRANCH | holds lost on reseat/restart | FIXED | f89c86adf2 (restart in plan) |
| 7 | 2 | WARNING | engine/fedseats.test.js | BRANCH | dangerous arm untested | FIXED | f06817d77a |
| 8 | 3 | WARNING | engine/fedseats.js:1143 | SELF | failed ownRemove hold | FIXED | f89c86adf2 |
| 9 | 3 | WARNING | .claude/plans/ownerhold-9765.md | BRANCH | reseat residual | FIXED | f89c86adf2 |
| 10 | 3 | WARNING | .claude/plans/ownerhold-9765.md | BRANCH | remove line overclaim | FIXED | f89c86adf2 |
| 11 | 3 | WARNING | engine/fedseats.js:1445 | BRANCH | edge missing from list | FIXED | f89c86adf2 (residual) |
| 12 | 4 | WARNING | engine/fedseats.js:1148 | SELF | unreadable-after permanent hold | FIXED | c88312d14a |
| 13 | 4 | WARNING | engine/fedseats.js:2153 | SELF | wording | FIXED | c88312d14a |
| 14 | 4 | WARNING | engine/fedseats.js:681 | BRANCH | fails open unreadable | FIXED | c88312d14a |
| 15 | 5 | WARNING | engine/fedseats.js:1459 | SELF | late pin escapes | FIXED | 34957c01b5 |
| 16 | 5 | WARNING | engine/fedseats.js:681 | BRANCH | link unreadable skips hold | FIXED | 34957c01b5 |
| 17 | 6 | WARNING | engine/fedseats.js:1439 | SELF | lazy pin time | FIXED | d17a0033bc |
| 18 | 6 | WARNING | engine/fedseats.js:1448 | SELF | drop every hold | FIXED | d17a0033bc |
| 19 | 6 | WARNING | engine/fedseats.js:1472 | BRANCH | holds never forgotten | DEFERRED | inert; clear reverted in 97a4039256 |
| 20 | 6 | WARNING | .claude/plans/ownerhold-9765.md | BRANCH | in-flight windows differ | FIXED | d17a0033bc |
| 21 | 7 | WARNING | engine/fedseats.js:1721 | SELF | clear on unreadable link | FIXED | 97a4039256 |
| 22 | 7 | WARNING | engine/fedseats.test.js | SELF | delete route order | FIXED | 97a4039256 |
| 23 | 8 | WARNING | engine/fedseats.test.js | SELF | test name | FIXED | 1d325c6be4 |
| 24 | 8 | WARNING | engine/fedseats.js | BRANCH | outage trade-off | DEFERRED | stated in plan |
| 25 | 8 | WARNING | engine/fedseats.js | BRANCH | unseen holds not reaped | DEFERRED | inert |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- One "is held" line per post during a hold; the hour-drop note stays generic; keyHeldByRemoved updates its map as
  it reads; stopAll does not clear holds (tests use unique ids); afterRemove's rejection arm leaves the flush to the
  60 s pass.

### Strengths (across all iterations)
- The hold sits at the one place every post is sealed, and held posts re-enter it on flush, so ordering and the
  per-invite limit hold.
- Every test opens the frames actually written under each key, with a control or fixture assertion, so each can
  fail on its dangerous arm.
- Release is by the removed party's pin, which revokeCheck drops in the same write as the rotation that excludes
  them; fail closed on unreadable records and failed checks.
