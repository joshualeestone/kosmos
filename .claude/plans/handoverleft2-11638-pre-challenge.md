---
pre_challenge: true
method: challenge-loop
branch: handoverleft2-11638
diff_hash: 115f115c35c4c5598a1a51f09eecba77be0655645db863ed7dacfffe79c2a82e
validation: passed
subdir_audit: passed
timestamp: 2026-12-21T23:33:19Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes. Round 1 found no BLOCKER, WARNING or CONVENTION.
**Total findings:** 3 (0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs)
**Fixed:** 0 | **Deferred:** 0 | **Asked (awaiting user):** 0

The branch was built stacked on handoverleft-11632 (PR #11639). After #11639 merged (7104bddcf2), it was rebased onto
main as one commit plus a plan line, and the loop was run fresh on that head (7e94c25953), reviewed as
`git diff origin/main...HEAD`.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| (none) | | | | | no BLOCKER, WARNING or CONVENTION was raised | | |

### NITs (non-blocking, across all iterations)
- [NIT] engine/handoverapprove-8710.test.js:116 - every twin case lists the unreadable row after the readable one; the code is order-independent (the unreadable set is checked after the loop), but no test fixes a twin listed first or past the 50 shown (iteration 1)
- [NIT] engine/handoverapprove.js:54 - the comment can be read as "any unreadable row with a well-formed id fails the list"; the code fails only when that id is also listed readably (iteration 1)
- [NIT] server.handovers-8710.test.js:117 - first.then(...) has no rejection handler, so a rejected call reports an unhandled rejection beside the failing assert; no hang (iteration 1)

### Strengths (across all iterations)
- The route checks the id against the engine's ID shape in the same 400 branch as the other shape checks, before the one-approval slot and the signer, so a crafted id cannot reach either (iteration 1)
- An unreadable row counts only when its id is well formed, matching entryOf, so junk rows cannot collide with a readable id and a good row beside a bad one is still shown (iteration 1)
- Each new test fails without its change; the h9 control proves the check is scoped to listed ids, and the server test pairs three refused ids with a 200 control (iteration 1)

### Validation
On 7e94c25953: 552 tests, 551 pass, 0 fail, 1 skipped (pre-pr PASSED, 69 test files and the gates); subdir audit passed.
