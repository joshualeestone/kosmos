---
pre_challenge: true
method: challenge-loop
branch: keyretry-11389
diff_hash: b04e7a7436ab0d607774255804c2ac224e193ebedd614418c9b7f6933609b9ca
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo's type-check/lint-fix/test/build sequence; validated instead with the runtime node and the no-schtasks preload: tools/pre-pr.sh on the final commit 2d866e1304 (reds only tools/test-connector-verbs.sh and tools/test-mktemp-template-4298.sh, box-known and in files this diff does not touch; no Node test red), the touched supervisor/keyed/create/policy suites 592 run / 474 pass / 0 fail / 118 skipped, and the signed-out suite 74/74 after the round-8 tests. Box e2e reds identical on unchanged origin/main and outside this diff: win32agyreply.e2e, win32agysignin.e2e "real agy", win32codexreply.e2e, win32musesignin.test.js)
subdir_audit: passed
timestamp: 2026-12-17T18:15:08Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the fleet's 8-round review cap (Splinter's standing rule: stop challenge loops at 8 rounds unless a BLOCKER is open; WARNINGs go to the card; the proof says converged:false). No round raised a BLOCKER. Round 8's two WARNINGs were both test gaps; they were closed with tests after round 8 (commit 2d866e1304, tests only, not reviewed by a further round).
**Total findings:** 17 (0 BLOCKERs, 17 WARNINGs, 0 CONVENTIONs, 28 NITs)
**Fixed:** 17 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] engine/win32keyed.js — the Grok hook refusal line would repeat every turn now that turnEnv runs per turn --> FIXED (388032e092, once per home and reason)
- [WARNING] engine/win32codexsup.signedout-5948.test.js — the CONTROL test did not test the change --> FIXED (388032e092, real wiring with only the per-turn read off)
- [NIT] wired test could inherit XAI_API_KEY from the process env --> applied
- [NIT] comments said turnEnv runs once at start --> applied
- [NIT] Gemini home switch on key removal not named --> applied (plan)
- [NIT] double build at start; o.rekey seam scope --> commented

#### Iteration 2
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] engine/win32codexsup.js — a Gemini home moving with the key left a conversation id in the other home, recovery relying on unmeasured resume-failure text --> FIXED (1a8666036a, drop the conversation when the CLI home moves)
- [WARNING] engine/win32codexsup.js — the per-turn hook check on a person's own ~/.grok not named --> FIXED (plan)
- [NIT] SAID_HOOKS never re-arms --> applied (re-arm on success)

#### Iteration 3
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] fresh start not logged --> FIXED (d287d42f65, fresh-session event)
- [WARNING] a passing pin failure could flip the home twice --> FIXED (d287d42f65; later replaced in round 4)
- [WARNING] premise (a Gemini key appearing moves GEMINI_CLI_HOME) untested with the real turnEnv --> FIXED (d287d42f65)

#### Iteration 4
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] the round-3 "same key, home moved, keep the last env" rule was inferred from the env's shape and stuck an agent on a login home after the person chose Google login --> FIXED (2f2d62f30c, turnEnv reports onPinFailed; only a reported failure keeps the env)
- [WARNING] a kept env was silent --> FIXED (kept-env said once per spell)
- [WARNING] no tests for key out, settings change, several turns --> FIXED (2f2d62f30c)

#### Iteration 5
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] SAID_HOOKS keyed by home, not agent --> FIXED (d94a7b5650, comment: one supervisor process per agent, so no two agents share the set)

#### Iteration 6
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] the production rebuild closure (onPinFailed wiring) untested --> FIXED (0e8ef75900, o.keyedTurnEnv seam, wired Gemini test, control fails unwired)
- [WARNING] a throwing rebuild was silent --> FIXED (rekey-failed said once per spell)
- [WARNING] deleted or unwritable key home not covered by the reasoning --> FIXED (comment)

#### Iteration 7
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] a key home that stays broken holds the agent with no limit --> FIXED (8d02f9b159, KEPT_ENV_TURNS = 3, kept-env-ended, test with control)

#### Iteration 8
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] no test that Codex/Antigravity/Muse ignore the per-turn rebuild --> FIXED after the round (2d866e1304, Codex test, control fails with the keyed-runner gate removed)
- [WARNING] nothing covered recovery after the cap and a second spell --> FIXED after the round (2d866e1304, control fails with the counter reset removed)
- [NIT] rekey shares a name with stream.rekey (session id); KEPT_ENV_TURNS placement; two test seams; onPinFailed also fires when no key home dir exists; raw e.message in rekey-failed

### Final Ledger

| # | Iter | Category | File | Description | Status | Resolution |
|---|------|----------|------|-------------|--------|------------|
| 1 | 1 | WARNING | win32keyed.js | hook refusal repeats per turn | FIXED | 388032e092 |
| 2 | 1 | WARNING | signedout test | CONTROL did not test the change | FIXED | 388032e092 |
| 3 | 2 | WARNING | win32codexsup.js | conversation id in another Gemini home | FIXED | 1a8666036a |
| 4 | 2 | WARNING | plan | per-turn hook check on ~/.grok | FIXED | 1a8666036a |
| 5 | 3 | WARNING | win32codexsup.js | fresh start not logged | FIXED | d287d42f65 |
| 6 | 3 | WARNING | win32codexsup.js | passing pin failure flips home | FIXED | d287d42f65, replaced 2f2d62f30c |
| 7 | 3 | WARNING | tests | premise untested with real turnEnv | FIXED | d287d42f65 |
| 8 | 4 | WARNING | win32codexsup.js | shape-based keep rule sticks on login home | FIXED | 2f2d62f30c |
| 9 | 4 | WARNING | win32codexsup.js | kept env silent | FIXED | 2f2d62f30c |
| 10 | 4 | WARNING | tests | key out / settings change uncovered | FIXED | 2f2d62f30c |
| 11 | 5 | WARNING | win32keyed.js | SAID_HOOKS keyed by home | FIXED | d94a7b5650 |
| 12 | 6 | WARNING | win32codexsup.js | rebuild closure untested | FIXED | 0e8ef75900 |
| 13 | 6 | WARNING | win32codexsup.js | throwing rebuild silent | FIXED | 0e8ef75900 |
| 14 | 6 | WARNING | win32codexsup.js | deleted key home case | FIXED | 0e8ef75900 |
| 15 | 7 | WARNING | win32codexsup.js | kept spell unbounded | FIXED | 8d02f9b159 |
| 16 | 8 | WARNING | tests | non-keyed runners untested | FIXED | 2d866e1304 (tests only, after round 8) |
| 17 | 8 | WARNING | tests | recovery after the cap untested | FIXED | 2d866e1304 (tests only, after round 8) |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- `rekey` shares a name with `stream.rekey()` (session id moves); `rebuildEnv` would read better (rounds 6, 7, 8)
- two test seams (`o.rekey` and `o.keyedTurnEnv`); most `o.rekey` tests could move onto `o.keyedTurnEnv` (rounds 7, 8)
- `KEPT_ENV_TURNS` sits between `cliHomeOf` and `keyOf` (round 8)
- `onPinFailed` also fires when no key home dir can be resolved; harmless (round 8)
- `rekey-failed` logs the raw error message (paths, never key contents today) (round 8)
- SAID_HOOKS reset iterates and deletes from one Set (rounds 6, 7)

### Strengths (across all iterations)
- The whole keyed env is rebuilt from the unchanged childEnv base each turn, so Gemini's home/NO_BROWSER rule stays in one place; rejected options and consequences are in the plan
- The keep-the-last-env exception rests on turnEnv's own report (onPinFailed), not on the env's shape, and is capped
- Every behaviour has a control: a test with only the per-turn read off stays signed out; each new branch fails its test when removed
- Per-turn log lines are said once per spell or per home, so the agent's log is not flooded; keys are compared, never logged
