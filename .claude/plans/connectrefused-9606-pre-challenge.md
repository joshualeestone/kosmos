---
pre_challenge: true
method: challenge-loop
branch: connectrefused-9606
diff_hash: c9f6bee7d38d8ba9ca638bd32f4ed9c9fad678352b8e7e32faef26582f2e9b22
validation: focused (Splinter #9486): QUEUED_HEAVY_ANNOUNCE=0 yarn test:pre-pr PASSED at d83cd0dd2e on main 076bfdf40b (rc 0, 498 tests, 0 fail, 10:34 CST); cli.refused-retry-6968, cli.connections-4451, cli.connfound-8519 26/26; the new arm's mutant (7 not routed) red; CI runs the rest
subdir_audit: not run (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-01T16:35:04Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes. Round 1 returned NITs only (6d).
**Total findings:** 3 (0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs)
**Fixed:** 2 NITs | **Deferred:** 1 NIT (a separate card's worth) | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (default)
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop commit yet)
- [NIT] install/kosmos:4537 — a TIMED-OUT connect (curl 18/28/52/56) still says the plain "nothing was connected", which may be false if the board took it --> recorded in the plan for a later card; out of this card's scope
- [NIT] cli.refused-retry-6968.test.js:236 — the arm's refusal is the curl stub's, so `seen` is empty by construction --> FIXED (d83cd0dd2e: named "stubbed", with a comment pointing at the busy CONTROL)
- [NIT] install/kosmos:4536 — "connect that" where Windows names the service --> FIXED (d83cd0dd2e: `connect $shown`)
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | NIT | install/kosmos:4537 | BRANCH | timed-out connect wording | DEFERRED | recorded in the plan |
| 2 | 1 | NIT | cli.refused-retry-6968.test.js:236 | BRANCH | arm name overclaimed a real refusal | FIXED | d83cd0dd2e |
| 3 | 1 | NIT | install/kosmos:4536 | BRANCH | the service not named | FIXED | d83cd0dd2e |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] install/kosmos:4537 — timed-out connect wording (iteration 1)

### Strengths (across all iterations)
- Routing 7 is correct in every path that reaches the case: interrupts exit through _connect_stop first, 130 is unreachable there, and a 7 always means nothing was sent (iteration 1)
- The arm goes red on the old code (measured by the reviewer), and no other test expects the old sentence for a refused connect (iteration 1)
