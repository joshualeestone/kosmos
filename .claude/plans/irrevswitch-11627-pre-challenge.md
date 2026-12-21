---
pre_challenge: true
method: challenge-loop
branch: irrevswitch-11627
diff_hash: fd76bf512b0e0f1e386d604904cea77a6af8770c21491c1e1b67d6223989ab35
validation: passed
subdir_audit: passed
timestamp: 2026-12-21T20:37:10Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the standing review-loop cap of 8 (Angel's must-follow rule: only an open BLOCKER earns round 9). Round 8 raised no BLOCKER; its two new WARNINGs were fixed in 93d9077 and the final validation passed on that HEAD. This is not a user-requested stop.
**Total findings:** 22 actionable (0 BLOCKERs, 19 WARNINGs, 3 CONVENTIONs incl. one synthetic validation finding) plus NITs
**Fixed:** 17 | **Deferred:** 5 distinct (several re-raised as duplicates) | **Asked (awaiting user):** 0

Diff base note: the hash is over origin/main...HEAD, which includes slice 2 (#11641, open, stacked beneath). Reviewers reviewed origin/irrevallow-11627...HEAD (this slice only).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 6 WARNINGs, 1 CONVENTION
**Self-generated:** 0 of the above (ITER_COMMITS empty)
- [WARNING] web/index.html: an unreadable setting hid the switch --> FIXED (59c72a1)
- [WARNING] web/index.html: the "Which actions?" list overclaimed what the hook checks --> FIXED (59c72a1)
- [WARNING] docs/browser-checks/render-irreversible-hold-switch-11627.js: the check bypassed the real click wiring --> FIXED (59c72a1)
- [WARNING] web/index.html: message and painted position could disagree --> FIXED (59c72a1)
- [WARNING] server.irreversible-hold-setting-11627.test.js: no proof a refused PUT writes nothing --> FIXED (59c72a1)
- [WARNING] server.js: bad body answers 400 where a write fault might be 500 --> DEFERRED: matches the sibling Settings routes
- [CONVENTION] docs/browser-checks: shots comment split --> FIXED (59c72a1)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/irreversiblehold-setting.js: an older install without the three markers read as new --> FIXED (15aa1c4, more EARLIER_RUN markers)
- [WARNING] engine/irreversiblehold-setting.js: exists-then-write race --> DEFERRED: one board per data root, and the PUT cannot precede listen
- [WARNING] server.js: ensureSettings failure swallowed --> DEFERRED: every agent launch rewrites it; residual in plan
- [WARNING] nightly re-settle --> DEFERRED: settled-once test covers an existing file
- [NIT] header wrap (fixed); hide hint once opened (not taken)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html: list did not name the real tools --> FIXED (b47fbd5)
- [WARNING] web/index.html: a press on an unread switch lifted the hold --> FIXED (b47fbd5; perturbation turns 2 checks red)
- [WARNING] .github/workflows, engine/win32board.js: other CI installs and the Windows shim did not carry the off default --> FIXED (b47fbd5)
- [WARNING] server.js: an agent can call the PUT --> DEFERRED: an agent can write the hold file directly anyway; residual in plan
- [WARNING] .claude/plans/irrevswitch-11627.md: markers, lowercase, worlds residual --> FIXED (b47fbd5)
- [NIT] tmpscope env check (fixed); lib re-require side effects, background-paint first-hold (not taken)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 2 (agent PUT, ensureSettings swallow)
- [WARNING] server.js: a failed settle write was silent --> FIXED (f68a9e2, log and test)
- [NIT] repaint race, localStorage, regex wiring (not taken)

#### Validation (6g)
- [CONVENTION] engine/installid-senders-5995.test.js: new file asks for ping.json without being listed --> FIXED (a609102, synthetic, BRANCH)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (the iteration 4 log-only fix was inadequate)
- [WARNING] server.js: a failed first write left a new install off forever --> FIXED (40343e2 retryDefault, a61251e give-up callback; perturbation turns 1 test red)
- [NIT] master in the list, unused http, nightly control arm, FILE capture comment (fixed); paint epoch race (not taken)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js: settle ordering unguarded at the call site --> FIXED (c263a73, comment naming the test that fails)
- [WARNING] web/index.html: IH_UNREAD not cleared when not read --> DEFERRED: not an issue, a failed read sets it false
- [NIT] localStorage stored command text (fixed); ensureSettings log (not taken)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] install/setup.sh: the Mac launchd job did not carry the off default --> FIXED (d026ba4, setup.sh block plus tools/test-hold-default-plist-11627.sh in test:shell)
- [WARNING] docs/browser-checks/README.md, plan: unreadable state described wrongly --> FIXED (d026ba4)
- [NIT] residual premise named the wrong file, log said retry when none, test restore of undefined (fixed); paint epoch race, at-less holds (not taken)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (retry wiring from iteration 5)
**Duplicates of prior findings:** 1 (marker list and installer ordering, iteration 6)
- [WARNING] server.js: a retry that finally saved did not rewrite the agents' settings --> FIXED (93d9077, onDone calls ensureSettings)
- [WARNING] server.js: a default forced off by the variable left no trace --> FIXED (93d9077, every settle logged with its reason)
- [CONVENTION] plist test wiring --> confirmed: in package.json test:shell
- [NIT] list drift test (not taken); ensureSettings UI promise (duplicate)
**Stopped at cap 8** with no open BLOCKER.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html | BRANCH | unreadable hid switch | FIXED | 59c72a1 |
| 2 | 1 | WARNING | web/index.html | BRANCH | list overclaimed | FIXED | 59c72a1 |
| 3 | 1 | WARNING | render-irreversible-hold-switch-11627.js | BRANCH | check bypassed wiring | FIXED | 59c72a1 |
| 4 | 1 | WARNING | web/index.html | BRANCH | message/position mismatch | FIXED | 59c72a1 |
| 5 | 1 | WARNING | server.irreversible-hold-setting-11627.test.js | BRANCH | refused PUT untested | FIXED | 59c72a1 |
| 6 | 1 | WARNING | server.js | BRANCH | 400 vs 500 | DEFERRED | sibling routes |
| 7 | 1 | CONVENTION | docs/browser-checks | BRANCH | shots comment | FIXED | 59c72a1 |
| 8 | 2 | WARNING | irreversiblehold-setting.js | BRANCH | missing markers | FIXED | 15aa1c4 |
| 9 | 2 | WARNING | irreversiblehold-setting.js | BRANCH | exists/write race | DEFERRED | one board per root |
| 10 | 2 | WARNING | server.js | BRANCH | ensureSettings swallow | DEFERRED | launch rewrites; plan |
| 11 | 2 | WARNING | nightly | BRANCH | re-settle | DEFERRED | settled-once test |
| 12 | 3 | WARNING | web/index.html | BRANCH | list tools | FIXED | b47fbd5 |
| 13 | 3 | WARNING | web/index.html | BRANCH | unread click lifted hold | FIXED | b47fbd5 |
| 14 | 3 | WARNING | workflows, win32board.js | BRANCH | CI and shim carry | FIXED | b47fbd5 |
| 15 | 3 | WARNING | server.js | BRANCH | agent can PUT | DEFERRED | file writable anyway; plan |
| 16 | 3 | WARNING | plan | BRANCH | markers, worlds | FIXED | b47fbd5 |
| 17 | 4 | WARNING | server.js | BRANCH | silent failed write | FIXED | f68a9e2 |
| 18 | 6g | CONVENTION | installid-senders-5995.test.js | BRANCH | name list | FIXED | a609102 |
| 19 | 5 | WARNING | server.js | SELF | failed write permanent off | FIXED | 40343e2, a61251e |
| 20 | 6 | WARNING | server.js | BRANCH | ordering unguarded | FIXED | c263a73 |
| 21 | 6 | WARNING | web/index.html | BRANCH | IH_UNREAD | DEFERRED | not an issue |
| 22 | 7 | WARNING | install/setup.sh | BRANCH | Mac plist carry | FIXED | d026ba4 |
| 23 | 7 | WARNING | README, plan | BRANCH | unreadable described wrong | FIXED | d026ba4 |
| 24 | 8 | WARNING | server.js | SELF | retry did not rewrite agent settings | FIXED | 93d9077 |
| 25 | 8 | WARNING | server.js | BRANCH | forced off leaves no trace | FIXED | 93d9077 |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- Hide the hint once "Which actions?" is opened (iteration 2)
- lib-sandbox-home re-require side effects (iteration 3, commented in iteration 7)
- Switch repaint has no epoch guard (iterations 4, 5, 7)
- First-hold marker keyed on an absent time repeats (iteration 7)
- A test tying the list copy to the hook's patterns (iteration 8)

### Strengths (across all iterations)
- The default is decided once and written; an existing file, chosen or damaged, is never overwritten (iterations 5, 7, 8)
- The fresh-board test asserts no earlier-run file exists before or after load, guarding the silent all-off failure (iteration 7)
- Linux, Mac and Windows carry only the fixed word off, with injection-shaped controls (iterations 7, 8)
- The PUT is screen-only and boolean-checked, and a refused PUT changes no file (iterations 1, 7)
- An unreadable setting fails closed to on, and its first press saves on (iterations 3, 7)

Final validation (6j): validation-log PASSED hash fd76bf512b0e on HEAD 93d9077, subdirectory audit clean. Perturbations run: unread-press guard (2 red), retry write (1 red).
