---
pre_challenge: true
method: challenge-loop
branch: dlnames-11943
diff_hash: 1c91e8fe16efa9661fe4d2934828a71b47fc6348e74414d22dc9bdf069a496ed
validation: passed
subdir_audit: passed
timestamp: 2026-12-28T19:02:14Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes (iteration 8 found NITs only)
**Total findings:** 13 actionable (0 BLOCKERs, 13 WARNINGs, 0 CONVENTIONs), 23 NITs
**Fixed:** 12 | **Deferred:** 1 | **Asked (awaiting user):** 0

Validation (queued-heavy, validation_log_run_or_skip plus subdir audit) passed before the loop and after every
iteration's commit: hashes 31af03335ec4, 9897cce7da1a, 94a9686ed5ad, 92c6fb0ccdb6, 59988a64369f, 3ff532fecee7,
4c269a10ef08, 1c91e8fe16ef (the last on the final HEAD b89b04efe; the 6j call skipped on that clean entry).
Every new guard was mutation-proven: disabling it fails only its own CLI's arm.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above (no loop commit existed yet)
- [WARNING] tools/windows/kosmos-cli.js:4746, install/kosmos:12500 — a case-blind name match fed an unattended full delete under --yes --> FIXED (a09d2442e: with --yes only the exact name picks)
- [WARNING] install/kosmos:11776, tools/windows/kosmos-cli.js:4728 — no-terminal hint said --yes removes only startup jobs even with names --> FIXED (a09d2442e)
- [WARNING] cli.agent-delete-leftovers-8547.test.js:461 — ambiguous-case test covered Windows only --> FIXED (a09d2442e, both CLIs)
- [WARNING] cli.agent-delete-leftovers-8547.test.js — no tests for ".", "..", "" --> FIXED (a09d2442e, both CLIs)
- [NIT] install/kosmos:11757 — stale "--yes only" comment (fixed)
- [NIT] refusal order and line-break wording differ between CLIs (fixed in iteration 3)
- [NIT] Mac drops removed names holding a tab or line break, Windows keeps them (pre-existing)
- [NIT] a refused name now costs one GET /api/removed (documented in the plan)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/windows/kosmos-cli.js:4750, install/kosmos:12503 — a shown name was refused as "not a removed agent" --> FIXED (ab26c4158: refusal gives the name to use; a shown name is never taken)
- [WARNING] cli.agent-delete-leftovers-8547.test.js:428 — no test that a named --yes still leaves a typed-name plan --> FIXED (ab26c4158)
- [NIT] line-break and order wording (duplicate of iteration 1)
- [NIT] no test for a name only in the leftovers array, or a named run answered n at a terminal

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above WARNINGs (the hint-wording NIT was the loop's own prose; the claim was cut)
- [WARNING] cli.agent-delete-leftovers-8547.test.js:117, :189 — refused-option arms lost their "nothing sent" assertion --> FIXED (0326d40a8)
- [WARNING] install/kosmos:11768 vs tools/windows/kosmos-cli.js:4724 — a name with a line break behaved differently and was untested --> FIXED (0326d40a8: both refuse it up front; Windows walks words in one ordered pass)
- [NIT] hint "which cannot be put back" over-claimed (claim removed)
- [NIT] --list closing line with names did not mention --yes (fixed)
- [NIT] help did not say --yes takes exact names (fixed)
- [NIT] Mac block comment stale (fixed)
- [NIT] Mac tab/CR filtering and node-crash path (pre-existing)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the --list footer wording came from iteration 3's fix)
- [WARNING] tools/windows/kosmos-cli.js:4809, install/kosmos:12568 — "--yes" advice after --list fails for a case-blind name --> FIXED (f4dd1812d: says exact names)
- [WARNING] tools/windows/kosmos-cli.js:4741, install/kosmos:12513 — an exact name that is also another agent's shown name could delete the wrong one --> FIXED (f4dd1812d: refused under --yes, naming the other)
- [NIT] several agents sharing one shown name get no hint
- [NIT] test header stale (fixed)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/windows/kosmos-cli.js:4790, install/kosmos:12549 — the engine's realCaseName can re-spell the target, bypassing the exact-name rule --> FIXED (7676ffaf1: with names and --yes such a plan is reported as not offered)
- [NIT] help "whole leftover" over-claimed (cut)
- [NIT] tab asymmetry (pre-existing)
- [NIT] --list arm did not check that unnamed agents were not read (fixed)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/windows/kosmos-cli.js:4705 — header comment stated the --yes hold without "no names" --> FIXED (a565e32b8)
- [NIT] help wording (shortened to what the code does)
- [NIT] several shared shown names give no hint
- [NIT] name-and-shown refusal gave no next step (fixed)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/windows/kosmos-cli.js:4796, install/kosmos:12557 — named --yes is a full delete with no terminal and no check that the caller made the agent --> DEFERRED: this is the plan's stated weakest premise and the accepted trade (the board records no maker); restated in the plan, to be stated on the card and PR
- [NIT] re-spelled-plan line omitted the given name (fixed, b89b04efe)
- [NIT] tab asymmetry (pre-existing)
- [NIT] order test ran one direction only (fixed)
- [NIT] no dedupe test (fixed; mutation red on both CLIs)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | kosmos-cli.js:4746 / kosmos:12500 | BRANCH | case-blind match under --yes | FIXED | a09d2442e |
| 2 | 1 | WARNING | kosmos:11776 / kosmos-cli.js:4728 | BRANCH | no-terminal hint wrong with names | FIXED | a09d2442e |
| 3 | 1 | WARNING | test:461 | BRANCH | ambiguous case Windows only | FIXED | a09d2442e |
| 4 | 1 | WARNING | test | BRANCH | no path-step tests | FIXED | a09d2442e |
| 5 | 2 | WARNING | kosmos-cli.js:4750 / kosmos:12503 | BRANCH | shown name refused falsely | FIXED | ab26c4158 |
| 6 | 2 | WARNING | test:428 | BRANCH | typed plan under named --yes untested | FIXED | ab26c4158 |
| 7 | 3 | WARNING | test:117,189 | BRANCH | refused option lost nothing-sent check | FIXED | 0326d40a8 |
| 8 | 3 | WARNING | kosmos:11768 / kosmos-cli.js:4724 | BRANCH | line-break name differs | FIXED | 0326d40a8 |
| 9 | 4 | WARNING | kosmos-cli.js:4809 / kosmos:12568 | SELF | --list footer --yes advice | FIXED | f4dd1812d |
| 10 | 4 | WARNING | kosmos-cli.js:4741 / kosmos:12513 | BRANCH | name that is another's shown name | FIXED | f4dd1812d |
| 11 | 5 | WARNING | kosmos-cli.js:4790 / kosmos:12549 | BRANCH | engine re-spelled target | FIXED | 7676ffaf1 |
| 12 | 6 | WARNING | kosmos-cli.js:4705 | BRANCH | header comment hold unqualified | FIXED | a565e32b8 |
| 13 | 7 | WARNING | kosmos-cli.js:4796 / kosmos:12557 | BRANCH | named --yes needs no terminal, no maker check | DEFERRED | plan's accepted weakest premise |

### NITs (non-blocking, open at convergence)
- [NIT] Mac drops removed names holding a tab or line break and flattens tabs in shown names; Windows keeps them (pre-existing; iterations 1, 3, 5, 7)
- [NIT] several removed agents sharing one shown name get "not a removed agent" with no candidates (iterations 4, 6, 8)
- [NIT] no test for a name only in the leftovers array, or a named run answered n at a terminal (iteration 2)
- [NIT] no named-run test with a name holding a space, quote, $ or glob character (iteration 8)
- [NIT] the no-names --yes help line could say "without names" (iteration 8)
- [NIT] kosmos-cli.js:4768 comment says the refusal names the name to give; true only for one match (iteration 8)

### Strengths (across all iterations)
- Any bad name refuses the whole run before any plan or DELETE, each refusal paired with a control that does delete (all iterations)
- A typed word only selects rows from the board's own /api/removed list; the path is encodeURIComponent of the listed or engine name (iterations 1, 5, 7)
- Mac names reach node through environment variables, never through the shell or the script text (iterations 1, 2, 6)
- Both CLIs share one RUNNERS test loop and match on order, messages, dedupe and exit codes (iterations 3, 7, 8)
- Without names, --yes still holds full leftovers, pinned by a test (all iterations)
