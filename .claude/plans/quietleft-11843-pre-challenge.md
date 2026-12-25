---
pre_challenge: true
method: challenge-loop
branch: quietleft-11843
diff_hash: a21eb3a68ac764cdf0bf21b5c395cd976772d81e7c5c5d7f046807e6b25f9881
validation: focused
subdir_audit: passed
timestamp: 2026-12-25T05:46:58Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes (iteration 8 raised NITs only)
**Total findings:** 6 actionable (0 BLOCKERs, 5 WARNINGs, 1 synthetic wide-sweep failure) plus NITs
**Fixed:** 6 | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation is focused, per the standing rule (no whole-suite local run; CI runs the suite). Three sweeps:
- **Every round:** the new and touched test files.
- **The help and parity set (24 files):** 424 tests, 0 fail.
- **The wide set (943 files):** every test that greps the repo, the audit and guard tests, and every test naming `kosmos project`, the CLIs or `engine/projects.js`.
  - On 1a92850433 it found 2 failures, both from the #3628 harness guard. They were fixed in 028784fdde.
  - On the final head 73d7db18ed, with a clean tree: 15999 tests, 0 fail.

Main did not move during the run (base f9d2c7acaf).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] install/kosmos:11148 — the lead-byte count undercounts text that is not UTF-8, so it reaches the board (exit 1, not 2) --> FIXED (5ecfff9360, strict decoder, refused with exit 2)
- [NIT] control characters counted before Windows drops them --> fixed in passing (5ecfff9360)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [NIT] "as every --check error" comment untrue; counter used $NODE, not kosmos_engine_node --> fixed in passing (3282f57ecf)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [NIT] the fallback does not drop control characters; the decoder strips a BOM; the plan described the fallback as the main path --> fixed in passing (4865043c4e)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above
- [WARNING] install/kosmos:11128 — refusing every project id that starts with `-` locks real projects out (the id-maker keeps leading dashes) --> FIXED (28ce894d96, only help flags and quiet options are refused; dash-id test on both CLIs)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] install/kosmos:11158 — the no-node fallback was untested --> FIXED (1a92850433, stub-node test; mutant measured)
- [WARNING] cli.project-quiet-11838.test.js:210 — the failed-request "This is not a go." was untested --> FIXED (1a92850433, proxy test; mutant measured)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged at 6**, then the wide sweep failed:
- [BLOCKER] final-validation: cli.exit-code-mapping-3628.test.js failed (the two new inline harnesses read a missing exit code as 0) --> FIXED (028784fdde)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] cli.project-quiet-11838.test.js:269 — nothing proved the stub forced the fallback --> FIXED (73d7db18ed, marker file asserted; rewording mutant makes it fail)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | install/kosmos:11148 | BRANCH | non-UTF-8 undercounted | FIXED | 5ecfff9360 |
| 2 | 4 | WARNING | install/kosmos:11128 | SELF | dash-led project ids refused | FIXED | 28ce894d96 |
| 3 | 5 | WARNING | install/kosmos:11158 | BRANCH | no-node fallback untested | FIXED | 1a92850433 |
| 4 | 5 | WARNING | cli.project-quiet-11838.test.js:210 | BRANCH | failed-request line untested | FIXED | 1a92850433 |
| 5 | 6 | BLOCKER | cli.exit-code-mapping-3628.test.js | BRANCH | inline harnesses map a missing exit code to 0 | FIXED | 028784fdde |
| 6 | 7 | WARNING | cli.project-quiet-11838.test.js:269 | SELF | fallback test had no control | FIXED | 73d7db18ed |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] both CLIs count the why before trimming, while the board trims; a trailing space can be refused by a CLI that the board would take (fails strict, predates this branch) (iterations 1 to 8)
- [NIT] the carve-out applies only when `project quiet` are the first two words; `kosmos project --help quiet <id> --check` still prints help, exit 0 (iterations 2, 6, 8)
- [NIT] a project whose id is exactly -h, --help, --check, --until or --end cannot be quieted from the CLI (accepted, in the plan) (iteration 5)
- [NIT] the Mac prints "This is not a go." as a second line after the stopped-board sentence; Windows puts it in one (iteration 7)
- [NIT] the proxy test's control excludes only "not running", not busy or unreachable (iteration 8)

### Strengths (across all iterations)
- the carve-out is narrow and fails closed: every help-plus-check order refuses with exit 2 before anything is sent, and plain help still exits 0 under a control on each CLI (iterations 1 to 8)
- the counting tests can fail: under the old code, 200 emoji count as 400 units or 800 bytes (iterations 3, 5, 7)
- every new test has a control that can return the dangerous answer (dash-id fixture, stub marker, proxy path) (iterations 5, 7, 8)
