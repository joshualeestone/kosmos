---
pre_challenge: true
method: challenge-loop
branch: kcwall-10228
diff_hash: 21863bb8466d8999d9a4cc4fe14194b5cca5bb88bcaa932f266d73cff49e07f3
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T07:57:34Z
iterations: 10
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 10
**Converged:** Yes (iteration 10 returned no BLOCKER, WARNING or CONVENTION)
**Total findings:** 17 actionable (1 BLOCKER, 15 WARNINGs, 1 CONVENTION), plus NITs listed below
**Fixed:** 17 | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation (repo validation plus the subdir CLAUDE.md audit) passed after every iteration, runs (1) to (10), and the
final gate on HEAD eedccfb0cb skipped on its clean entry for this hash. Each behaviour fix was perturbed (the fix
taken out) and its test went red before the fix was restored.

Self-generated counts below are the Origin acted on, from where the cited line was written; they are a signal, not a
metric.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 1 CONVENTION
**Self-generated:** 0
- [BLOCKER] engine/keychainwall.js decide: own-home path compared unnormalised, wrong on Windows --> FIXED (a862eb85e7)
- [WARNING] bin/agent-supervisor.sh: an agy agent with no wall answer logged nothing --> FIXED (a862eb85e7)
- [WARNING] engine/keychainwall.js decide: overlap checked one way, log folders not checked --> FIXED (a862eb85e7)
- [CONVENTION] .claude/plans/kcwall-10228.md: plan did not match the call made --> FIXED (a862eb85e7)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 3 WARNINGs
**Self-generated:** 0
- [WARNING] engine/keychainwall.js wordsFor: no check on the homes argument (a wall around "undefined") --> FIXED (7828892572)
- [WARNING] engine/keychainwall.js decide: agy name not checked before joining a path --> FIXED (7828892572)
- [WARNING] bin/agent-supervisor.sh: no-answer wording did not cover a list that no longer names the agent --> FIXED (7828892572)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs (taken, so the loop continued on new code)
**Self-generated:** 0
- [NIT] split the overlap reason; discard a cut-short answer; give the test its own name --> taken (4acd21dea5)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs
**Self-generated:** 0
- [WARNING] engine/keychainwall.js: plain realpath keeps the typed letter case, so FOO could be handed foo's home --> FIXED (df453e82d6, native realpath plus a case arm)
- [WARNING] engine/keychainwall.js header: signed-in agy turn behind the wall not stated as unmeasured --> FIXED (df453e82d6)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 1 WARNING
**Self-generated:** 0
- [WARNING] engine/keychainwall.js decideHome: two agy agents differing only in case share one home and keychain (gap from slice 2) --> FIXED (6da9f8a4a6, the second one stops with a reason)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 1 WARNING
**Self-generated:** 1
- [WARNING] supervisor.keychainwall-10228.test.js: the case arm used the real system and would fail off the Mac --> FIXED (a6f925f1db, stand-ins plus a Mac-only real-lookup arm)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 2 WARNINGs
**Self-generated:** 0
- [WARNING] engine/keychainwall.js OWN_HOME_RULE: a walled agy could not cd into or resolve its own home (measured: EPERM) --> FIXED (5218a0fb21, metadata-only allow on agent-homes, test with the rule removed as control)
- [WARNING] engine/keychainwall.js header: "every walled agent is refused the agents' homes" holds only within one store --> FIXED (5218a0fb21)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs
**Self-generated:** 1
- [WARNING] supervisor.keychainwall-10228.test.js: no arm for an own home inside a log folder --> FIXED (45a9146fe7)
- [WARNING] .claude/plans/kcwall-10228.md: native-realpath spelling premise not named --> FIXED (45a9146fe7)

#### Iteration 9
**Reviewer model:** opus
**New findings:** 1 WARNING
**Self-generated:** 0
- [WARNING] engine/keychainwall.js: letter-case and hard-link routes round the wall unmeasured --> FIXED (eedccfb0cb, measured and pinned: both refused from inside; header says a process outside the wall can link a file in)

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/keychainwall.js decide | BRANCH | unnormalised path compare | FIXED | a862eb85e7 |
| 2 | 1 | WARNING | bin/agent-supervisor.sh | BRANCH | silent agy log | FIXED | a862eb85e7 |
| 3 | 1 | WARNING | engine/keychainwall.js decide | BRANCH | one-way overlap | FIXED | a862eb85e7 |
| 4 | 1 | CONVENTION | .claude/plans/kcwall-10228.md | BRANCH | plan mismatch | FIXED | a862eb85e7 |
| 5 | 2 | WARNING | engine/keychainwall.js wordsFor | BRANCH | homes arg unchecked | FIXED | 7828892572 |
| 6 | 2 | WARNING | engine/keychainwall.js decide | BRANCH | agy name unchecked | FIXED | 7828892572 |
| 7 | 2 | WARNING | bin/agent-supervisor.sh | BRANCH | no-answer wording | FIXED | 7828892572 |
| 8 | 4 | WARNING | engine/keychainwall.js | BRANCH | case via plain realpath | FIXED | df453e82d6 |
| 9 | 4 | WARNING | engine/keychainwall.js header | BRANCH | unmeasured turn unstated | FIXED | df453e82d6 |
| 10 | 5 | WARNING | engine/keychainwall.js decideHome | BRANCH | case-sharing homes | FIXED | 6da9f8a4a6 |
| 11 | 6 | WARNING | supervisor.keychainwall-10228.test.js | SELF | case arm off-Mac | FIXED | a6f925f1db |
| 12 | 7 | WARNING | engine/keychainwall.js OWN_HOME_RULE | BRANCH | cannot reach own home | FIXED | 5218a0fb21 |
| 13 | 7 | WARNING | engine/keychainwall.js header | BRANCH | store-scope wording | FIXED | 5218a0fb21 |
| 14 | 8 | WARNING | supervisor.keychainwall-10228.test.js | SELF | log-folder arm missing | FIXED | 45a9146fe7 |
| 15 | 8 | WARNING | .claude/plans/kcwall-10228.md | BRANCH | premise unnamed | FIXED | 45a9146fe7 |
| 16 | 9 | WARNING | engine/keychainwall.js | BRANCH | case and hard-link routes | FIXED | eedccfb0cb |

### NITs (non-blocking, across all iterations)
- [NIT] agent-homes itself is not resolved; a symlinked agent-homes would leave Codex, Grok and Gemini unwalled against it (Kosmos makes it a plain folder; agy is caught by decideHome) (iterations 5, 10)
- [NIT] the outside-link-then-read half of the hard-link note is measured by hand, not in a test or the plan (iteration 10)
- [NIT] overlaps compares case-sensitively; safe because both sides are native-realpath spellings (iteration 10)
- [NIT] ask_keychain_wall is silent for agy with no node, consistent because the own-home step needs node too (iteration 10)
- [NIT] a swapped home between check and launch fails closed, unmeasured (iteration 5)

### Strengths (across all iterations)
- Every folder goes in as a -D parameter, never spliced; the own-home allow is last and wins for exactly one folder
- The own home is given back only after native-realpath, location, name and overlap checks, each with a unit arm
- The sandbox behaviour test carries same-run controls for every refusal and removes each allow rule to show it matters
- A cut-short or missing answer from node is discarded and logged; an unlisted agent's launch is unchanged word for word
