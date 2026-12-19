---
pre_challenge: true
method: challenge-loop
branch: secretbody-11413
diff_hash: 17619dded006c34509fe2fc7286832dbff25f041cd9f41a0087c92b2d17ce49a
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T01:53:25Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes (iteration 3 returned NITs only)
**Total findings:** 3 actionable (0 BLOCKERs, 2 WARNINGs, 1 CONVENTION), plus NITs
**Fixed:** 3 | **Deferred:** 0 | **Asked (awaiting user):** 0

Validation: tools/pre-pr.sh at 66ebf69880, PASSED (531 tests in the run, 0 failed; hash 17619dded006). pre-pr chose no tests for install/kosmos itself, so every test that drives either command was run by hand after each round: cli.connections-4451, cli.accountkey-11389, cli.maybecodes-11125, cli.board-proof-1765, cli.refused-retry-6968, cli.unknown-flag-4889, cli.connfound-8519 (125 pass), plus cli.busy-health-4466, server.connheld-4451, engine/connections and the two Windows CLI tests on the first build (220 pass).

Control: with the body-file and answer-file removal taken out of the shared interrupt cleanup, two #4451 interrupt tests went red ("leaves no token file behind"); restored by git after the commit.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 4 NITs
- [WARNING] install/kosmos:5716 - calling the helper on the left of `||` switched `set -e` off inside it and in the request's background job --> FIXED (661e7dcd7f): the helper always returns 0 and reports through `_ssb_status`; the callers run it as a plain command
- [CONVENTION] install/kosmos:5271 - the helpers sat between cmd_accounts_key's header and the function, and the header still promised this refactor --> FIXED (661e7dcd7f)
- [NIT] stale "connect's" wording in kosmos_curl's comments --> fixed; [NIT] accounts key not pinned to the helper --> pinned in the #6432 test; [NIT] behaviour changes not all in the plan --> listed

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] install/kosmos:5276 - the section header said the exit-code mapping was shared; each command still has its own --> FIXED (66ebf69880): the header says each reads the outcome in its own words and the two must be kept in step
- [NIT] the no-newline arm's comment; connect reading a writer exit 4 as empty; the answer read before the body file's removal under set -e; a blank line detaching a doc comment --> all fixed (66ebf69880)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | install/kosmos:5716 | BRANCH | set -e off under a `||` call | FIXED | 661e7dcd7f |
| 2 | 1 | CONVENTION | install/kosmos:5271 | BRANCH | header detached and stale | FIXED | 661e7dcd7f |
| 3 | 2 | WARNING | install/kosmos:5276 | SELF | header overclaimed what is shared | FIXED | 66ebf69880 |

### NITs (non-blocking, across all iterations)
- [NIT] plan line 28: the no-newline answer case, not a status-only one, is what changed for accounts key (iteration 3)
- [NIT] install/kosmos:5313: `_ssb_status` 0 also covers a request kosmos_curl refused before sending (rc 7|96|97|98); the callers read `_ssb_rc` for that (iteration 3)
- [NIT] install/kosmos:5430: status 1 relies on the helper having said why; a comment at those returns would say so (iteration 3)
- [NIT] cli.accountkey-11389.test.js: the interrupt cleanup is exercised through connect only, which covers the shared helper (iteration 3)

### Strengths (across all iterations)
- The secret still goes only stdin to node to a mode-600 file, never argv or the environment; the traps are set before the writer and every path removes the file
- The sentences both commands say are byte for byte as before, and the #6432 test now fails by name if either command stops sending through the helper
