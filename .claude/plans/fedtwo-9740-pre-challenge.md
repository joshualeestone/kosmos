---
pre_challenge: true
method: challenge-loop
branch: fedtwo-9740
diff_hash: fc5df8810001ff10caf56db69172d2806e79cd49c93044dff30db58001b42767
validation: passed (focused, per Splinter 11-30: tools/fed-two-e2e-9740.js 59/59 at the last code change, 34/34 focused tests)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-03T03:31:33Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped after iteration 8 by Splinter's standing rule for this lane (2026-10-22, restated
2026-10-26): "past round 8 only an open BLOCKER continues". Iteration 8 raised no BLOCKER (3 WARNINGs: one
documented and fixed in comments, two already-disclosed fragilities). Every iteration raised 0 BLOCKERs.
**Total findings:** 63 (0 BLOCKERs, 23 WARNINGs, 6 CONVENTIONs, 34 NITs)
**Fixed:** 39 | **Deferred:** 5 | **Asked (awaiting user):** 0

Validation is focused, not the whole suite (Splinter 2026-11-30): the harness itself against the October debug
binaries (`FEDPROOF_BIN_DIR=/Volumes/BigLobsterStorage/targets/renet-4693/debug`) after every iteration's code
changes (51, 53, 54, 56, 56, 58, 59, 59 checks, all PASS), plus engine.reachable, tools.browser-checks-quiet-4253,
tools.pwsh-cache-6352, tools.every-test-runs, tools.fedproof-helpers-in-sync-6287, no-name-refs-3071 and
no-brand-refs-1881 (34/34). Iteration 8's fixes were comments only, so the 59/59 run on 0a1689eeaa stands.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 5 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/fed-two-e2e-9740.js:639 - bad-code control asserted only !== 200 --> FIXED (7dfbca1cd7): 409 not-found
- [WARNING] tools/fed-two-e2e-9740.js:700 - spent-code check asserted only !== 200 --> FIXED (7dfbca1cd7): already-used
- [WARNING] tools/fed-two-e2e-9740.js:713 - withdrawn-code check asserted only !== 200 --> FIXED (7dfbca1cd7): not-found
- [WARNING] tools/fed-two-e2e-9740.js:692 - post-remove watch had no liveness arm --> FIXED (7dfbca1cd7): relay alive, A seated
- [CONVENTION] dead NOT_CONNECTED, dead fedproofNextLine, stale C comment, stale domain rationale, "three boards" --> FIXED (7dfbca1cd7)
- [NIT] header numbering, usage build text, sealing-half check, seat shapes, post responses logged --> FIXED (7dfbca1cd7)
- Run: 53/53

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 1 (the liveness control's overclaim, from iteration 1's fix)
- [WARNING] tools/fed-two-e2e-9740.js:685 - A's post-remove post not shown to have left --> FIXED (1605e2db22)
- [WARNING] tools/fed-two-e2e-9740.js:680 - rotation race after remove --> FIXED (1605e2db22): reasoned and written down; made deterministic in iteration 5
- [WARNING] tools/fed-two-e2e-9740.js:694 - "A kept its seat" overclaimed --> FIXED (1605e2db22)
- [CONVENTION] helpers comment named a fixed pair --> FIXED (1605e2db22)
- [NIT] header sentence, domain comment, quiet test list --> FIXED; post() one-liner --> DEFERRED (copied from original, harmless)
- Run: 54/54

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 2 (the 'placed' equality and the single leak check, iteration 2 code)
- [WARNING] B's post-remove post not shown to have left --> FIXED (21681c2372)
- [WARNING] step 8 required 'placed' where step 7 accepts any non-could_not --> FIXED (21681c2372)
- [WARNING] A's post-remove timing undocumented, one combined leak label --> FIXED (21681c2372): two labelled checks
- [NIT] null guards, live-run card naming, plan "re-runs on a change", guard comment, line wrap --> FIXED (21681c2372)
- Run: 56/56

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 (post-left checks' meaning and the new-key comment, iteration 3 code)
- [WARNING] post-left checks could go red for seat state --> FIXED (e75143b12b): the red's meaning is written down
- [WARNING] new-key comment misnamed the mechanism --> FIXED (e75143b12b)
- [WARNING] already-used depends on coordinator check order --> FIXED (e75143b12b): comment
- [WARNING] one-character control could land in the sealing half --> FIXED (e75143b12b): asserted in the coordinator half
- [WARNING] binaries might lack withdraw --> FIXED (e75143b12b): plan states step 9 answered withdrawn:true on them
- [NIT] header wrap --> FIXED; watchdog margins, double rowOf --> no change needed
- Run: 56/56

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 (A's immediate post, iteration 2's decision)
- [WARNING] A's post-remove check was timing-dependent --> FIXED (20b172d091): A posts only after its room key epoch rises; the window is filed as #9765 (reasoned, unobserved)
- [WARNING] earlier postUntilSent tries not typed-watched --> FIXED (20b172d091)
- [NIT] withdraw route's two sides, header controls list, sealing label, guard comment --> FIXED; watchdog sign-in settle --> noted in comment; post() --> DEFERRED
- Run: 58/58

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] both web sign-ups shared one device_id --> FIXED (4229fe2097); six earlier runs had passed with it
- [NIT] -p build note, step 9 order comment, rotation diagnostics --> FIXED; .localhost parity --> DEFERRED (shared helpers compare it)
- Run: 59/59

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 1 (the seat control from iteration 1 omitted B)
- [WARNING] A to B absence did not require B's seat live --> FIXED (0a1689eeaa)
- [WARNING] left-B check depends on the relay keeping a removed guest's seat --> FIXED (0a1689eeaa): comment names it
- [NIT] end labels named each post, guard wrap, quiet test lists companybackup --> FIXED; REL.args leftover --> DEFERRED (harmless); fed-own's own stale comment --> out of scope (file untouched)
- Run: 59/59

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] tools/fed-two-e2e-9740.js:22 - default binaries not stated to meet the header's requirements --> FIXED (62142c75c3): stated, and what a step 5 or 9 red means on another build
- [WARNING] coordinator and relay ordering dependencies --> DEFERRED: already disclosed in comments at each check; the reviewer calls it a known fragility, not a defect
- [WARNING] step 7's control relies on B's agent being added in step 6 --> no change needed: asserted in step 6 ("B adds its agent")
- [NIT] guard prose "two files" --> FIXED (62142c75c3); watchdog retry margin --> no change needed
- Loop stopped here by the 8-round rule (see Summary).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | tools/fed-two-e2e-9740.js:639 | BRANCH | bad-code control by reason | FIXED | 7dfbca1cd7 |
| 2 | 1 | WARNING | tools/fed-two-e2e-9740.js:700 | BRANCH | spent-code by reason | FIXED | 7dfbca1cd7 |
| 3 | 1 | WARNING | tools/fed-two-e2e-9740.js:713 | BRANCH | withdrawn-code by reason | FIXED | 7dfbca1cd7 |
| 4 | 1 | WARNING | tools/fed-two-e2e-9740.js:692 | BRANCH | post-remove liveness | FIXED | 7dfbca1cd7 |
| 5 | 1 | CONVENTION | tools/fed-two-e2e-9740.js:440 | BRANCH | dead copied helpers and stale comments | FIXED | 7dfbca1cd7 |
| 6 | 2 | WARNING | tools/fed-two-e2e-9740.js:685 | BRANCH | A's post shown to leave | FIXED | 1605e2db22 |
| 7 | 2 | WARNING | tools/fed-two-e2e-9740.js:680 | BRANCH | rotation race | FIXED | 20b172d091 (#9765 filed) |
| 8 | 2 | WARNING | tools/fed-two-e2e-9740.js:694 | SELF | seat control overclaim | FIXED | 1605e2db22 |
| 9 | 3 | WARNING | tools/fed-two-e2e-9740.js:688 | SELF | B's post shown to leave | FIXED | 21681c2372 |
| 10 | 3 | WARNING | tools/fed-two-e2e-9740.js:691 | SELF | placed vs could_not | FIXED | 21681c2372 |
| 11 | 3 | WARNING | tools/fed-two-e2e-9740.js:682 | SELF | timing label | FIXED | 21681c2372 |
| 12 | 4 | WARNING | tools/fed-two-e2e-9740.js:696 | SELF | post-left red meaning | FIXED | e75143b12b |
| 13 | 4 | WARNING | tools/fed-two-e2e-9740.js:683 | SELF | mechanism comment | FIXED | e75143b12b |
| 14 | 4 | WARNING | tools/fed-two-e2e-9740.js:720 | BRANCH | already-used order | FIXED | e75143b12b |
| 15 | 4 | WARNING | tools/fed-two-e2e-9740.js:627 | BRANCH | control in coordinator half | FIXED | e75143b12b |
| 16 | 4 | WARNING | .claude/plans/fedtwo-9740.md:31 | BRANCH | binaries carry withdraw | FIXED | e75143b12b |
| 17 | 5 | WARNING | tools/fed-two-e2e-9740.js:686 | SELF | deterministic A post | FIXED | 20b172d091 |
| 18 | 5 | WARNING | tools/fed-two-e2e-9740.js:452 | BRANCH | every try typed-watched | FIXED | 20b172d091 |
| 19 | 6 | WARNING | tools/fed-two-e2e-9740.js:321 | BRANCH | per-account device_id | FIXED | 4229fe2097 |
| 20 | 7 | WARNING | tools/fed-two-e2e-9740.js:733 | SELF | B seat in the control | FIXED | 0a1689eeaa |
| 21 | 7 | WARNING | tools/fed-two-e2e-9740.js:711 | BRANCH | relay ticket dependency | FIXED | 0a1689eeaa |
| 22 | 8 | WARNING | tools/fed-two-e2e-9740.js:22 | BRANCH | default build stated | FIXED | 62142c75c3 |
| 23 | 8 | WARNING | tools/fed-two-e2e-9740.js:740 | BRANCH | ordering dependencies | DEFERRED | disclosed at each check |
| 24 | 8 | WARNING | tools/fed-two-e2e-9740.js:638 | BRANCH | B's agent added in step 6 | DEFERRED | asserted in step 6 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- post() assigns then returns (copied from the original); REL.args kept and unread; the .localhost name kept for parity with the shared helpers; fed-own-e2e.js's own helpers comment is stale (file untouched here).

### Strengths (across all iterations)
- Every route, field, reason string, seat shape and the seal record path were checked against the real code by each reviewer.
- Each absence has a control that can fail: each post shown to have left, relay running, both seats live, both rooms readable, the key epoch shown to rotate.
- The shared helpers stay byte-identical to fed-own-e2e.js, enforced by the in-sync guard; no product code touched; local coordinator and relay only.
