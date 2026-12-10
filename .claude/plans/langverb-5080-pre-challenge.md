---
pre_challenge: true
method: challenge-loop
branch: langverb-5080
diff_hash: 819a9ccdfb3449bad40ea85c5b17d9bc318b7c1f4d057b576a372c186ce9a634
validation: passed
subdir_audit: passed
timestamp: 2026-12-10T21:24:21Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 23 (0 BLOCKERs, 7 WARNINGs, 0 CONVENTIONs, 16 NITs)
**Fixed:** 7 WARNINGs (plus 6 NITs taken) | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/languageline.js:43 — a chosen language was said as the agents' language when the AGENT_WORKFORCE_PERSON_LOCALE override (which read() puts first) was set --> FIXED (65d466dc): the override line names it whatever the choice says
- [WARNING] engine/languageline.js:31 — "nothing changes" was false when Automatic was saved: tellAgent takes out a block an earlier Settings choice wrote --> FIXED (65d466dc)
- [NIT] engine/languageline.js:17 — "region" is LANG on Linux --> taken (65d466dc)
- [NIT] install/kosmos:7429 — the "show their usage" list lacked language --> taken (65d466dc)
- [NIT] cli.language-5080.test.js — no Windows --help check --> taken (65d466dc)
- [NIT] server.agent-language-5080.test.js:61 — route via covered only for the fallback

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/languageline.js:39 — the unreadable-choice line ran before the override line, though read() checks the override first --> FIXED (02cac4a8)
- [NIT] engine/languageline.js:31 — "is taken out" only when Automatic was saved; the route could not tell --> taken (02cac4a8): the route adds `saved`, asserted before and after a save
- [NIT] engine/languageline.js:39 — same as the warning
- [NIT] .claude/plans/langverb-5080.md — not-checked list

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/languageline.js:48 — "Agents write to you in X" for a sure Automatic read overstated: running agents get it at start or a save --> FIXED (6ee4762f)
- [NIT] engine/languageline.js:36 — "setting" for an environment variable --> taken (6ee4762f)
- [NIT] engine/languageline.js:17 — "region or locale" --> taken (6ee4762f)
- [NIT] engine/languageline.js:39 — new agents with no block

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above (both sentences written in iteration 3)
- [WARNING] engine/languageline.js:46 — "running agents are told it when Kosmos starts" missed the save path --> FIXED (152ac1ed) by deleting the claim
- [WARNING] engine/languageline.js:41 — "a new agent writes in English" not guaranteed (pasted instructions) --> FIXED (152ac1ed) by deleting the claim
- [NIT] engine/languageline.js:46 — cached sure read
- [NIT] engine/personlanguage.js:133 — long doc comment
- [NIT] engine/languageline.js:14 — SOURCES has no settings entry

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/languageline.js:43 | BRANCH | override not named over a chosen language | FIXED | 65d466dc |
| 2 | 1 | WARNING | engine/languageline.js:31 | BRANCH | "nothing changes" false with Automatic saved | FIXED | 65d466dc |
| 3 | 2 | WARNING | engine/languageline.js:39 | BRANCH | unreadable choice line before the override | FIXED | 02cac4a8 |
| 4 | 3 | WARNING | engine/languageline.js:48 | BRANCH | sure Automatic said as agents' language now | FIXED | 6ee4762f |
| 5 | 4 | WARNING | engine/languageline.js:46 | SELF | timing claim missed the save path | FIXED | 152ac1ed (deleted) |
| 6 | 4 | WARNING | engine/languageline.js:41 | SELF | new-agent claim not guaranteed | FIXED | 152ac1ed (deleted) |

### NITs (non-blocking, across all iterations)
- [NIT] engine/languageline.js — SOURCES.override is unreachable and words the source differently from the override line (iteration 5)
- [NIT] engine/languageline.js — the sure Automatic line does not use the "Agents write to you in" phrase (iteration 5)
- [NIT] engine/personlanguage.js:133 — read() doc comment is long (iteration 4)
- [NIT] engine/languageline.js — a cached sure read is kept until the board restarts (iteration 4)
- [NIT] server.agent-language-5080.test.js — route via asserted only for the fallback (iteration 1)

### Strengths (across all iterations)
- `via` and `saved` are additive; every caller of read() reads named fields, and via survives both caches (iterations 1, 3, 5)
- Both CLIs mirror `accounts`: help line, usage list, --help that reads nothing, dispatch, board token only, one copy of the words (all)
- Tests fail if the feature is removed: a dispatch mutation fails both Mac CLI checks (iteration 1 plan, 5)
- Final validation: pre-pr PASSED (121 test files and the gates), audit rc 0
