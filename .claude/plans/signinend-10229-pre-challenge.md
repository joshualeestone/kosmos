---
pre_challenge: true
method: challenge-loop
branch: signinend-10229
diff_hash: 6b7486e2fc1aae17bb628726d2e82a480d62dcf3900d09c195e5cdfd7e450e7a
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T17:39:31Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round cap (Splinter's standing rule, 10-22, restated 10-26: past round 8 only an open BLOCKER continues). Round 8 raised no BLOCKER; its WARNINGs, CONVENTION and NITs were fixed in 6bf5006ecd or recorded as residuals in the plan.
**Total findings:** 1 BLOCKER, 24 WARNINGs, 3 CONVENTIONs, about 20 NITs
**Fixed:** 22 | **Deferred:** 6 | **Asked (awaiting user):** 0

Validation is the repo's focused pre-PR run (`yarn -s test:pre-pr`, guards plus focused tests; CI runs the whole suite). Every round's changed tests were also run directly: engine/signinend-10229.test.js, rawwrites-8718, agysignin, musesignin, tmuxsignin, server.runners, tmux-kill-socket-6857 (165 of 165 at 6bf5006ecd). Each guard was mutation-checked: turned off, its arm fails.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] engine/tmuxsignin.js — new raw writeFileSync breaks the rawwrites-8718 census --> FIXED (5bfee2ab3f, securewrite.writeSecret)
- [WARNING] server.js — boot sweep ends another running board's live sign-in --> FIXED (5bfee2ab3f, record names its board)
- [WARNING] engine/tmuxsignin.js — whole tree may end a child meant to outlive the sign-in --> DEFERRED: Muse's program is itself a child of the pane shell; named as a known risk in the plan
- [WARNING] engine/tmuxsignin.js — one ps per process on the event loop --> FIXED (5bfee2ab3f, one ps -A)
- [WARNING] engine/signinend-10229.test.js — Muse arm not Mac-only --> FIXED (5bfee2ab3f)
- [NIT] lstart depends on TZ/locale --> FIXED (5bfee2ab3f, TZ=UTC LC_ALL=C)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tmuxsignin.js:endLeftover — record dropped when ps fails --> FIXED (1f527133c1)
- [WARNING] engine/tmuxsignin.js:signal — gate throw from the KILL timer --> FIXED (1f527133c1)
- [WARNING] engine/tmuxsignin.js — up to three ps -A per start --> FIXED (1f527133c1, one table shared)
- [WARNING] reused-pid arm cannot fail on old code --> DEFERRED: the plan says so; it guards the helper, not the wiring
- [NIT] list-panes prefix match --> FIXED (1f527133c1, '=' target)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tmuxsignin.js:endSession — failed first ps then recovered second drops the record --> FIXED (ce76f33f38)
- [WARNING] engine/tmuxsignin.js — Muse's login unfindable after its pane shell died --> FIXED (ce76f33f38, process group)
- [WARNING] Linux xdg-open browser ended --> DEFERRED: same as iteration 1, named in the plan
- [WARNING] overlapping boards leave a sign-in until the next start --> DEFERRED: named residual; ending another board's live sign-in is the worse error
- [NIT] KILL timer one ps per member --> FIXED (ce76f33f38)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tmuxsignin.js:snapshot — Date.parse reads UTC text in local zone --> FIXED (ac1e79e553)
- [WARNING] panePid trusts any numeric fake tmux output --> DEFERRED: every fake returns non-numeric text; a numeric one would be a deliberate test of this path, and the gate still applies
- [WARNING] start/end not atBoot not documented --> FIXED (ac1e79e553, plan)
- [NIT] plan omits pgid --> FIXED (ac1e79e553)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] engine/tmuxsignin.js:snapshot — reused group number passes the start-time check --> FIXED (4a5df0fdd3, 10 s window, new test)
- [WARNING] engine/signinend-10229.test.js — stand-ins never exit if the test is killed --> FIXED (4a5df0fdd3)
- [NIT] socket files left behind --> FIXED (4a5df0fdd3)
- [NIT] startedAt dead code --> FIXED (4a5df0fdd3)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] lstart can drift a second on Linux --> FIXED (8607c4c6cc, sameStart within 2 s)
- [WARNING] end() ends another live board's sign-in --> FIXED (8607c4c6cc, only a new Sign in replaces; new test arm)
- [WARNING] synchronous ps on the event loop --> DEFERRED: bounded, one table per end/start, fails closed
- [NIT] endSession has no win32 guard --> FIXED (8607c4c6cc)
- [NIT] socket dir on Linux --> FIXED (8607c4c6cc)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 5 NITs
**Self-generated:** 2 of the above
- [WARNING] group window lower bound has no slack --> FIXED (07d6179941)
- [WARNING] failed ps leaves no log line --> FIXED (07d6179941)
- [WARNING] recordPane overwrites a kept record --> FIXED (07d6179941, new test)
- [CONVENTION] raw 2000 literal --> FIXED (07d6179941, START_SLACK_MS)
- [NIT] except comment stronger than code; maxBuffer --> FIXED (07d6179941)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 2 of the above
- [WARNING] engine/signinend-10229.test.js — cleanup SIGKILLs pids that may have been reused --> FIXED (6bf5006ecd, killOurs checks start time)
- [WARNING] unrecorded sign-in orphaned if its board dies --> DEFERRED: named residual in the plan
- [WARNING] BusyBox ps without pgid/lstart --> FIXED (6bf5006ecd, plan residual)
- [WARNING] a new Sign in ends another board's sign-in --> FIXED (6bf5006ecd, stated in the plan as the intended rule)
- [CONVENTION] stray comment; log prefix differs from the sign-ins' own --> FIXED (6bf5006ecd)
- [NIT] plan test accounting; review-round references in comments --> FIXED (6bf5006ecd)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/tmuxsignin.js | BRANCH | raw write breaks census | FIXED | 5bfee2ab3f |
| 2 | 1 | WARNING | server.js | BRANCH | boot sweep ends a live board's sign-in | FIXED | 5bfee2ab3f |
| 3 | 1 | WARNING | engine/tmuxsignin.js | BRANCH | tree may end a lasting child | DEFERRED | plan risk |
| 4 | 2 | WARNING | engine/tmuxsignin.js | SELF | record dropped on ps failure | FIXED | 1f527133c1 |
| 5 | 3 | WARNING | engine/tmuxsignin.js | SELF | Muse login after shell died | FIXED | ce76f33f38 |
| 6 | 5 | WARNING | engine/tmuxsignin.js | SELF | reused group number | FIXED | 4a5df0fdd3 |
| 7 | 6 | WARNING | engine/tmuxsignin.js | SELF | end() ends live board's sign-in | FIXED | 8607c4c6cc |
| 8 | 7 | WARNING | engine/tmuxsignin.js | SELF | kept record overwritten | FIXED | 07d6179941 |
| 9 | 8 | WARNING | engine/signinend-10229.test.js | SELF | test kills reused pids | FIXED | 6bf5006ecd |

### NITs (non-blocking, across all iterations)
- [NIT] kill-session uses a prefix target where list-panes uses '=' (iterations 3, 5): left, existing tests assert its arguments
- [NIT] gate refusal swallowed in table()/signal() hides a missing seam (iteration 7): fails closed
- [NIT] restart arm passes partly because isPid excludes the test pid (iteration 6): comment added in endLeftover

### Strengths (across all iterations)
- Signals by pid only, with start-time checks; never by name, never pid 1 or the board itself
- Nothing new can throw out of end(), start(), the KILL timer or the boot sweep
- Tree read before kill-session; process-group fallback for Muse's shell shape
- Real tmux on private sockets, a CONTROL arm, and a positive arm beside every negative arm
