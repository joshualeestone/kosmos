---
pre_challenge: true
method: challenge-loop
branch: multicheck-10650
diff_hash: fed47f6e8763c5d3cff5c0aa98b7141f2a5b65a1593e56b3018644f118962c6c
validation: passed
subdir_audit: passed
timestamp: 2026-12-10T03:26:28Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes (iteration 4 returned no BLOCKER, WARNING or CONVENTION)
**Total findings:** 6 actionable (0 BLOCKERs, 6 WARNINGs, 0 CONVENTIONs) and 14 NITs
**Fixed:** 5 | **Deferred:** 1 | **Asked (awaiting user):** 0

The change: `kosmos task check` takes several checks in one line, and `--built` last, in both CLIs (install/kosmos and
tools/windows/kosmos-cli.js). The line is read whole first; each check goes through the one-check route in turn, so the
task's history is what as many single commands write; the first refusal stops the line and names what was recorded
and what was not sent; `--built` makes the bare mark `kosmos task built` makes.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] install/kosmos, tools/windows/kosmos-cli.js - after a failed mark both CLIs said "not marked built, add a note", wrong after a timeout or another refusal --> FIXED (5057a6ae1a): only "The checks above are recorded."; the board's reason is the one instruction
- [WARNING] install/kosmos - `( cmd_task built ) || rc=$?` turned set -e off inside the built arm --> FIXED (5057a6ae1a): `set +e; ( set -e; ... ); rc=$?; set -e`
- [WARNING] both CLIs - some single-check refusals changed words or order --> FIXED (5057a6ae1a): the line's shape is read first, `--built` is the flag only after whole checks; three old refusals pinned
- [NIT] the unreached line did not name the check --> FIXED (5057a6ae1a)
- [NIT] untested paths (later --moved-to, single check with --built, no answer mid-line) --> FIXED (5057a6ae1a)
- [NIT] plan count, guide wording, a repeated command --> FIXED (5057a6ae1a)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] cli.task-check-multi-10650.test.js - no test for a bad --moved-to in a later check, an already-reported check mid-line, an unanswered mark --> FIXED (6acdef5e48)
- [WARNING] the line is not all-or-nothing --> DEFERRED: the plan names it as the weakest premise, and the reviewer said nothing needs changing
- [NIT] a comment block above the wrong function --> FIXED (6acdef5e48)
- [NIT] the second parse needs a comment --> FIXED (6acdef5e48)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the guide sentence written in iteration 1)
- [WARNING] engine/taskguide.js - "the whole line is checked before anything is sent" reads as all-or-nothing --> FIXED (6072683450): the sentence now says only the words are checked, and what happens when Kosmos refuses one
- [NIT] a stale test title --> FIXED (6072683450)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged:** no new actionable findings.

#### Final validation
- PASSED: 120 test files and the gates, hash fed47f6e8763 (the diff this proof names).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | install/kosmos, tools/windows/kosmos-cli.js | BRANCH | wrong advice after a failed mark | FIXED | 5057a6ae1a |
| 2 | 1 | WARNING | install/kosmos | BRANCH | set -e off inside the built arm | FIXED | 5057a6ae1a |
| 3 | 1 | WARNING | both CLIs | BRANCH | single-check refusals changed | FIXED | 5057a6ae1a |
| 4 | 2 | WARNING | cli.task-check-multi-10650.test.js | BRANCH | three untested paths | FIXED | 6acdef5e48 |
| 5 | 2 | WARNING | plan | BRANCH | not all-or-nothing | DEFERRED | stated as the weakest premise |
| 6 | 3 | WARNING | engine/taskguide.js | SELF | guide reads as all-or-nothing | FIXED | 6072683450 |

### NITs (non-blocking, across all iterations)
- the usage line does not show --moved-to in later checks (iteration 3)
- no test of a stop after a timeout, only a dropped connection (iteration 3)
- no test of `--moved-to <n> --built` as the last check (iteration 4)
- bash tests the raw "how" for an option, Windows the cleaned one (pre-existing; iteration 2)
- the mutation checks are measured by hand, not scripted (iterations 2, 4)

### Strengths (across all iterations)
- No second write path: each check uses the one-check route, and a test compares the bodies with real single commands
- The two parsers agree word for word, including the order of refusals
- bash 3.2 and set -u handled: no empty-array expansion
- Every stop names what was recorded and what was not sent
